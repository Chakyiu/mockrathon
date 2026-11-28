import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { clampMemory, clampTimeout } from "./limits.js";

export type SandboxJob = {
  source: string;
  timeoutMs: number;
  memoryMb: number;
  request: unknown;
};

export type SandboxResult =
  | { ok: true; value: unknown }
  | { ok: false; message: string };

export type Sandbox = {
  run(job: SandboxJob): Promise<SandboxResult>;
  stop(): Promise<void>;
};

type Worker = ChildProcessByStdio<Writable, Readable, Readable>;

type Pending = {
  resolve: (result: SandboxResult) => void;
  timer: NodeJS.Timeout;
  proc: Worker;
};

const workerPath = fileURLToPath(new URL("../worker.js", import.meta.url));
// shortcut: if the isolate timeout never returns, kill the child and start another.
const PARENT_GRACE_MS = 500;

export function startSandbox(): Sandbox {
  let child: Worker | undefined;
  let seq = 0;
  let stopped = false;
  let queue: Promise<void> = Promise.resolve();
  const pending = new Map<string, Pending>();

  function failProc(proc: Worker | undefined, message: string): void {
    if (proc === undefined) {
      return;
    }
    for (const [id, item] of pending) {
      if (item.proc !== proc) {
        continue;
      }
      clearTimeout(item.timer);
      pending.delete(id);
      item.resolve({ ok: false, message });
    }
  }

  function onLine(line: string): void {
    let parsed: { id?: unknown; ok?: unknown; value?: unknown; message?: unknown };
    try {
      parsed = JSON.parse(line) as typeof parsed;
    } catch {
      return;
    }
    if (typeof parsed.id !== "string") {
      return;
    }
    const item = pending.get(parsed.id);
    if (item === undefined) {
      return;
    }
    clearTimeout(item.timer);
    pending.delete(parsed.id);
    if (parsed.ok === true) {
      item.resolve({ ok: true, value: parsed.value });
      return;
    }
    item.resolve({
      ok: false,
      message: typeof parsed.message === "string" ? parsed.message : "script failed",
    });
  }

  function spawnWorker(): Worker {
    const proc = spawn(process.execPath, ["--no-node-snapshot", workerPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child = proc;
    createInterface({ input: proc.stdout }).on("line", onLine);
    proc.stderr.on("data", () => undefined);
    proc.on("error", () => {
      if (child === proc) {
        child = undefined;
      }
      failProc(proc, "worker failed to start");
    });
    proc.on("exit", () => {
      if (child === proc) {
        child = undefined;
      }
      failProc(proc, "worker exited");
    });
    return proc;
  }

  function ensure(): Worker {
    if (child === undefined || child.exitCode !== null) {
      return spawnWorker();
    }
    return child;
  }

  function execute(job: SandboxJob): Promise<SandboxResult> {
    if (stopped) {
      return Promise.resolve({ ok: false, message: "sandbox stopped" });
    }
    const timeoutMs = clampTimeout(job.timeoutMs);
    const memoryMb = clampMemory(job.memoryMb);
    const proc = ensure();
    const id = String(++seq);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!pending.has(id)) {
          return;
        }
        pending.delete(id);
        resolve({ ok: false, message: "worker timeout" });
        if (child === proc) {
          child = undefined;
        }
        proc.kill();
        setTimeout(() => {
          if (proc.exitCode === null) {
            proc.kill("SIGKILL");
          }
        }, 200).unref();
      }, timeoutMs + PARENT_GRACE_MS);
      pending.set(id, { resolve, timer, proc });
      const payload = JSON.stringify({
        id,
        source: job.source,
        timeoutMs,
        memoryMb,
        request: job.request,
      });
      proc.stdin.write(`${payload}\n`, (error) => {
        if (error === undefined || error === null || !pending.has(id)) {
          return;
        }
        clearTimeout(timer);
        pending.delete(id);
        resolve({ ok: false, message: "worker write failed" });
      });
    });
  }

  return {
    run(job) {
      const current = queue.then(() => execute(job));
      queue = current.then(
        () => undefined,
        () => undefined,
      );
      return current;
    },
    async stop() {
      stopped = true;
      const proc = child;
      child = undefined;
      failProc(proc, "sandbox stopped");
      if (proc === undefined || proc.exitCode !== null) {
        return;
      }
      proc.kill();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (proc.exitCode === null) {
            proc.kill("SIGKILL");
          }
          resolve();
        }, 1_000);
        proc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}
