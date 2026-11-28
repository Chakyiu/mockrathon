import path from "node:path";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { createIngress } from "./ingress/unmatched.js";

// Sandbox worker is not started. isolated-vm is not a dependency of this process.
const db = openDatabase(databaseUrlFromEnv());
const ingress = createIngress(true);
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

async function shutdown(): Promise<void> {
  await ingress.close();
  await control.close();
  db.close();
  process.exit(0);
}
