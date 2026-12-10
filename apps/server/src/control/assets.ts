import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  deleteAsset,
  getAsset,
  getProject,
  insertAsset,
  listAssets,
  listAssetUsers,
  updateAsset,
  type AppDatabase,
} from "@mockrathon/db";
import { loadInstallSettings } from "./install-settings.js";
import { parseUuid } from "@mockrathon/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { assetFile } from "../runtime.js";

export function registerAssetRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  dataDir: string,
): void {
  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/assets",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      if (projectId === undefined || (await getProject(db.orm, projectId)) === undefined) {
        return missing(reply);
      }
      const rows = await listAssets(db.orm, projectId);
      return rows.map(toAsset);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/assets",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      if (projectId === undefined || (await getProject(db.orm, projectId)) === undefined) {
        return missing(reply);
      }
      if (!request.isMultipart()) {
        return invalid(reply, "expected multipart upload");
      }
      let file: Awaited<ReturnType<typeof request.file>>;
      try {
        file = await request.file();
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
          return reply.code(413).send({ error: "asset_too_large" });
        }
        throw error;
      }
      if (file === undefined) {
        return invalid(reply, "file is required");
      }
      const bytes = await file.toBuffer();
      const cap = (await loadInstallSettings(db)).max_asset_bytes;
      if (file.file.truncated || bytes.length > cap) {
        return reply.code(413).send({ error: "asset_too_large" });
      }
      const assetId = randomUUID();
      const destination = assetFile(dataDir, projectId, assetId);
      const temporary = `${destination}.part`;
      await mkdir(path.dirname(destination), { recursive: true });
      try {
        await writeFile(temporary, bytes);
        await rename(temporary, destination);
        const row = await insertAsset(db.orm, {
          id: assetId,
          project_id: projectId,
          filename: safeFilename(file.filename),
          content_type: safeContentType(file.mimetype),
          byte_size: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          storage_key: `assets/${projectId}/${assetId}`,
          created_at: Date.now(),
        });
        return reply.code(201).send(toAsset(row));
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined);
        await rm(destination, { force: true }).catch(() => undefined);
        throw error;
      }
    },
  );

  app.put<{ Params: { projectId: string; assetId: string } }>(
    "/api/projects/:projectId/assets/:assetId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const assetId = parseUuid(request.params.assetId);
      if (projectId === undefined || assetId === undefined) {
        return missing(reply);
      }
      const asset = await getAsset(db.orm, projectId, assetId);
      if (asset === undefined) {
        return missing(reply);
      }
      if (!request.isMultipart()) {
        return invalid(reply, "expected multipart upload");
      }
      let file: Awaited<ReturnType<typeof request.file>>;
      try {
        file = await request.file();
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
          return reply.code(413).send({ error: "asset_too_large" });
        }
        throw error;
      }
      if (file === undefined) {
        return invalid(reply, "file is required");
      }
      const bytes = await file.toBuffer();
      const cap = (await loadInstallSettings(db)).max_asset_bytes;
      if (file.file.truncated || bytes.length > cap) {
        return reply.code(413).send({ error: "asset_too_large" });
      }
      const destination = assetFile(dataDir, projectId, assetId);
      const temporary = `${destination}.part`;
      await mkdir(path.dirname(destination), { recursive: true });
      try {
        await writeFile(temporary, bytes);
        await rename(temporary, destination);
        const row = await updateAsset(db.orm, projectId, assetId, {
          filename: safeFilename(file.filename),
          content_type: safeContentType(file.mimetype),
          byte_size: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
        if (row === undefined) {
          return missing(reply);
        }
        return toAsset(row);
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined);
        throw error;
      }
    },
  );

  app.get<{
    Params: { projectId: string; assetId: string };
    Querystring: { download?: string };
  }>("/api/projects/:projectId/assets/:assetId", async (request, reply) => {
    const projectId = parseUuid(request.params.projectId);
    const assetId = parseUuid(request.params.assetId);
    if (projectId === undefined || assetId === undefined) {
      return missing(reply);
    }
    const asset = await getAsset(db.orm, projectId, assetId);
    if (asset === undefined) {
      return missing(reply);
    }
    if (request.query.download === "1") {
      const filePath = assetFile(dataDir, projectId, asset.id);
      if (!(await exists(filePath))) {
        return missing(reply);
      }
      return reply.type(asset.content_type).send(createReadStream(filePath));
    }
    return toAsset(asset);
  });

  app.delete<{ Params: { projectId: string; assetId: string } }>(
    "/api/projects/:projectId/assets/:assetId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const assetId = parseUuid(request.params.assetId);
      if (projectId === undefined || assetId === undefined) {
        return missing(reply);
      }
      const asset = await getAsset(db.orm, projectId, assetId);
      if (asset === undefined) {
        return missing(reply);
      }
      const users = await listAssetUsers(db.orm, projectId, assetId);
      if (users.length > 0) {
        const routes = users.map((user) => `${user.method} ${user.path_template}`).join(", ");
        return reply.code(409).send({ error: "asset_in_use", message: `Used by ${routes}.` });
      }
      if (!(await deleteAsset(db.orm, projectId, assetId))) {
        return missing(reply);
      }
      await rm(assetFile(dataDir, projectId, assetId), { force: true }).catch(() => undefined);
      return reply.code(204).send();
    },
  );
}

function toAsset(row: {
  id: string;
  project_id: string;
  filename: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  created_at: number;
}) {
  return {
    id: row.id,
    project_id: row.project_id,
    filename: row.filename,
    content_type: row.content_type,
    byte_size: row.byte_size,
    sha256: row.sha256,
    created_at: row.created_at,
  };
}

function safeFilename(name: string): string {
  const base = path
    .basename(name.replaceAll("\\", "/"))
    .replace(/[\r\n\0]/g, "")
    .trim()
    .slice(0, 200);
  if (base === "" || base === "." || base === "..") {
    return "file";
  }
  return base;
}

function safeContentType(value: string): string {
  const type = value.trim();
  if (type === "" || type.length > 200 || /[\r\n\0]/.test(type)) {
    return "application/octet-stream";
  }
  return type;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function invalid(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: "invalid_request", message });
}

function missing(reply: FastifyReply) {
  return reply.code(404).send({ error: "not_found" });
}
