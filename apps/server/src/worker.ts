import { createInterface } from "node:readline";
import ivm from "isolated-vm";
import {
  clampMemory,
  clampTimeout,
  SCRIPT_BODY_MAX_BYTES,
  SCRIPT_SOURCE_MAX_CHARS,
} from "./sandbox/limits.js";

const lines = createInterface({ input: process.stdin });
let chain = Promise.resolve();

lines.on("line", (line) => {
  chain = chain.then(() => runLine(line), () => runLine(line));
});

lines.on("close", () => {
  void chain.then(() => {
    process.exit(0);
  });
});

process.on("uncaughtException", () => {
  process.exit(1);
});
process.on("unhandledRejection", () => {
  process.exit(1);
});

async function runLine(line: string): Promise<void> {
  let id = "";
  try {
    const job = JSON.parse(line) as {
      id?: unknown;
      source?: unknown;
      timeoutMs?: unknown;
      memoryMb?: unknown;
      request?: unknown;
    };
    if (typeof job.id !== "string") {
      return;
    }
    id = job.id;
    if (typeof job.source !== "string" || job.source.length > SCRIPT_SOURCE_MAX_CHARS) {
      reply({ id, ok: false, message: "invalid script" });
      return;
    }
    const value = await runJob(job.source, job.timeoutMs, job.memoryMb, job.request);
    writeValue(id, value);
  } catch (error) {
    if (id !== "") {
      reply({ id, ok: false, message: messageOf(error) });
    }
  }
}

async function runJob(
  source: string,
  timeoutValue: unknown,
  memoryValue: unknown,
  request: unknown,
): Promise<unknown> {
  const timeoutMs = clampTimeout(timeoutValue);
  const memoryMb = clampMemory(memoryValue);
  const isolate = new ivm.Isolate({
    memoryLimit: memoryMb,
    onCatastrophicError() {
      process.exit(1);
    },
  });
  const started = Date.now();
  try {
    const context = await isolate.createContext();
    const script = await isolate.compileScript(source, { filename: "mock.js" });
    await script.run(context, { timeout: timeoutMs });
    const remaining = Math.max(1, timeoutMs - (Date.now() - started));
    const handle = await context.global.get("handle", { reference: true });
    if (handle.typeof !== "function") {
      throw new Error("handle is not a function");
    }
    return await handle.apply(undefined, [request], {
      timeout: remaining,
      arguments: { copy: true },
      result: { copy: true, promise: true },
    });
  } finally {
    disposeQuietly(isolate);
  }
}

function writeValue(id: string, value: unknown): void {
  const encoded = JSON.stringify({ id, ok: true, value });
  if (encoded.length > SCRIPT_BODY_MAX_BYTES + 65_536) {
    reply({ id, ok: false, message: "result too large" });
    return;
  }
  process.stdout.write(`${encoded}\n`);
}

function reply(message: { id: string; ok: false; message: string }): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function disposeQuietly(isolate: ivm.Isolate): void {
  try {
    if (!isolate.isDisposed) {
      isolate.dispose();
    }
  } catch {
    // A memory abort may already have disposed the isolate.
  }
}

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : "script failed";
  return message.slice(0, 500);
}
