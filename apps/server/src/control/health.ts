import type { AppDatabase } from "@mockrathon/db";
import Fastify from "fastify";
import { registerProjectRoutes } from "./resources.js";

export function createControl(db: AppDatabase, logger = false) {
  const app = Fastify({ logger });
  app.get("/health", async () => {
    await db.ping();
    return { status: "ok" };
  });
  registerProjectRoutes(app, db);
  return app;
}
