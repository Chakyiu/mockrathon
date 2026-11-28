import type { AppDatabase } from "@mockrathon/db";
import { DEFAULT_MAX_ASSET_BYTES } from "@mockrathon/shared";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import { resolveRuntime, type RuntimeOptions } from "../runtime.js";
import { registerAuthRoutes } from "./auth.js";
import { registerAssetRoutes } from "./assets.js";
import { registerProjectRoutes } from "./resources.js";

export function createControl(db: AppDatabase, loggerOrOptions: boolean | RuntimeOptions = false) {
  const { logger, dataDir } = resolveRuntime(loggerOrOptions);
  const app = Fastify({
    logger,
    bodyLimit: DEFAULT_MAX_ASSET_BYTES + 1024 * 1024,
  });
  void app.register(multipart, {
    limits: { fileSize: DEFAULT_MAX_ASSET_BYTES, files: 1 },
    throwFileSizeLimit: false,
  });
  app.get("/health", async () => {
    await db.ping();
    return { status: "ok" };
  });
  registerProjectRoutes(app, db, dataDir);
  registerAuthRoutes(app, db);
  registerAssetRoutes(app, db, dataDir);
  return app;
}
