import path from "node:path";
import { openDatabase, pruneRequestLogs } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { bootstrapAdmin } from "./control/platform.js";
import { createIngress } from "./ingress/app.js";

// Ingress supervises the sandbox worker. isolated-vm loads only in that child.
const db = openDatabase(databaseUrlFromEnv());
await bootstrapAdmin(db);
const ingress = createIngress(db, true);
const control = createControl(db, true);

try {
  await ingress.listen({
    host: "0.0.0.0",
    port: listenPort("MOCKRATHON_INGRESS_PORT", 8080),
  });
  await control.listen({
    host: "0.0.0.0",
    port: listenPort("MOCKRATHON_CONTROL_PORT", 8088),
  });
} catch (error) {
  await ingress.close();
  await control.close();
  db.close();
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

function databaseUrlFromEnv(): string {
  const configured = process.env.DATABASE_URL;
  if (configured !== undefined && configured !== "") {
    return configured;
  }
  const dir = process.env.MOCKRATHON_DATA_DIR ?? "/data";
  const file = path.join(dir, "mockrathon.db");
  return `sqlite://${file.startsWith("/") ? "" : "/"}${file}`;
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
  db.close();
  process.exit(0);
}
