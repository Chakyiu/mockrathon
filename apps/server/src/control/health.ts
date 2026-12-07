import type { AppDatabase } from "@mockrathon/db";
import { DEFAULT_MAX_ASSET_BYTES } from "@mockrathon/shared";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import { resolveRuntime, type RuntimeOptions } from "../runtime.js";
import { registerGuard } from "./access.js";
import { loadInstallSettings } from "./install-settings.js";
import { registerAuthRoutes } from "./auth.js";
import { registerPlatformRoutes } from "./platform.js";
import { registerAssetRoutes } from "./assets.js";
import { registerFolderRoutes } from "./folders.js";
import { registerLogRoutes } from "./logs.js";
import { registerProjectRoutes } from "./resources.js";
import { registerTestRequestRoutes } from "./test-request.js";
import { registerTransferRoutes } from "./transfer.js";
import { registerWeb } from "./web.js";

export function createControl(db: AppDatabase, loggerOrOptions: boolean | RuntimeOptions = false) {
  const { logger, dataDir } = resolveRuntime(loggerOrOptions);
  const ingressUrl =
    typeof loggerOrOptions === "boolean" ? ingressOrigin() : (loggerOrOptions.ingressUrl ?? ingressOrigin());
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
  app.get("/api/runtime", async () => ({
    ingress_origin: ingressOrigin(),
    install_settings: await loadInstallSettings(db),
  }));
  registerGuard(app, db);
  registerPlatformRoutes(app, db);
  registerProjectRoutes(app, db, dataDir);
  registerTestRequestRoutes(app, db, ingressUrl);
  registerLogRoutes(app, db);
  registerAuthRoutes(app, db);
  registerAssetRoutes(app, db, dataDir);
  registerFolderRoutes(app, db);
  registerTransferRoutes(app, db, dataDir);
  registerWeb(app);
  return app;
}

function ingressOrigin(): string {
  const raw = process.env.MOCKRATHON_INGRESS_PORT;
  const port = raw === undefined || raw === "" ? 8080 : Number(raw);
  const safe = Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 8080;
  return `http://127.0.0.1:${safe}`;
}
