import { lookup } from "node:dns/promises";
import path from "node:path";
import { isPostgresUrl, openDatabaseAsync, pruneRequestLogs } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { bootstrapAdmin } from "./control/platform.js";
import { selectDatabaseUrl } from "./database-url.js";
import { createIngress } from "./ingress/app.js";

// Ingress supervises the sandbox worker. isolated-vm loads only in that child.
const databaseUrl = selectDatabaseUrl({
  configured: process.env.DATABASE_URL,
  sqliteFallback: sqliteFallback(),
  postgresHost: process.env.POSTGRES_HOST,
  postgresUser: process.env.POSTGRES_USER,
  postgresPassword: process.env.POSTGRES_PASSWORD,
  postgresDatabase: process.env.POSTGRES_DB,
  postgresHostResolves: await postgresHostResolves(process.env.POSTGRES_HOST),
});
console.log(`database ${isPostgresUrl(databaseUrl) ? "postgres" : "sqlite"}`);
const db = await openReady(databaseUrl);
await bootstrapAdmin(db);
const ingressPort = listenPort("MOCKRATHON_INGRESS_PORT", 8080);
const ingress = createIngress(db, true);
const control = createControl(db, {
  logger: true,
  ingressUrl: `http://127.0.0.1:${ingressPort}`,
});

try {
  await ingress.listen({
    host: "0.0.0.0",
    port: ingressPort,
  });
  await control.listen({
    host: "0.0.0.0",
    port: listenPort("MOCKRATHON_CONTROL_PORT", 8088),
  });
} catch (error) {
  await ingress.close();
  await control.close();
  await db.close();
  throw error;
}

const pruneTimer = setInterval(() => {
  void pruneRequestLogs(db.orm).catch(reportPrune);
}, 60 * 60 * 1000);
pruneTimer.unref();
void pruneRequestLogs(db.orm).catch(reportPrune);

process.once("SIGTERM", () => {
  void shutdown();
});
process.once("SIGINT", () => {
  void shutdown();
});

function sqliteFallback(): string {
  const dir = process.env.MOCKRATHON_DATA_DIR ?? "/data";
  const file = path.join(dir, "mockrathon.db");
  return `sqlite://${file.startsWith("/") ? "" : "/"}${file}`;
}

async function postgresHostResolves(host: string | undefined): Promise<boolean> {
  if (host === undefined || host === "") {
    return false;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup(host).then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 1000);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function openReady(url: string) {
  if (!isPostgresUrl(url)) {
    return openDatabaseAsync(url);
  }
  const deadline = Date.now() + 30_000;
  let announced = false;
  for (;;) {
    try {
      return await openDatabaseAsync(url);
    } catch (error) {
      if (!isRetryable(error) || Date.now() >= deadline) {
        throw error;
      }
      if (!announced) {
        console.error("waiting for postgres");
        announced = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function isRetryable(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    if ("code" in current) {
      const code = (current as { code: unknown }).code;
      if (
        code === "ECONNREFUSED" ||
        code === "ENOTFOUND" ||
        code === "EAI_AGAIN" ||
        code === "ECONNRESET" ||
        code === "57P03" ||
        code === "08001" ||
        code === "08006"
      ) {
        return true;
      }
    }
    if ("errors" in current && Array.isArray((current as { errors: unknown }).errors)) {
      if ((current as { errors: unknown[] }).errors.some((item) => isRetryable(item))) {
        return true;
      }
    }
    current = "cause" in current ? (current as { cause: unknown }).cause : undefined;
  }
  return false;
}

function listenPort(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} must be an integer from 1 to 65535`);
  }
  return value;
}

function reportPrune(error: unknown): void {
  console.error("request log prune failed", error);
}

async function shutdown(): Promise<void> {
  clearInterval(pruneTimer);
  await ingress.close();
  await control.close();
  await db.close();
  process.exit(0);
}
