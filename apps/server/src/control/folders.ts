import { randomUUID } from "node:crypto";
import {
  deleteFolder,
  getFolder,
  insertFolder,
  listFolders,
  updateFolder,
  type AppDatabase,
  type FoldersTable,
} from "@mockrathon/db";
import { folderCreateSchema, folderPatchSchema, parseUuid } from "@mockrathon/shared";
import type { FastifyInstance } from "fastify";
import { findProject, invalid, missing, readJson } from "./resources.js";

export function registerFolderRoutes(app: FastifyInstance, db: AppDatabase): void {
  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/folders",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const rows = await listFolders(db.orm, project.id);
      return rows.map(toFolder);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/folders",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(folderCreateSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      const parent = await parentInProject(db, project.id, input.data.parent_id ?? null);
      if (!parent.ok) {
        return invalid(reply, parent.message);
      }
      const now = Date.now();
      const row = await insertFolder(db.orm, {
        id: randomUUID(),
        project_id: project.id,
        parent_id: parent.id,
        name: input.data.name,
        position: input.data.position ?? now,
        created_at: now,
        updated_at: now,
      });
      return reply.code(201).send(toFolder(row));
    },
  );

  app.patch<{ Params: { projectId: string; folderId: string } }>(
    "/api/projects/:projectId/folders/:folderId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const folderId = parseUuid(request.params.folderId);
      if (projectId === undefined || folderId === undefined) {
        return missing(reply);
      }
      const input = readJson(folderPatchSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      if (!hasField(input.data)) {
        return invalid(reply, "no fields");
      }
      const existing = await getFolder(db.orm, projectId, folderId);
      if (existing === undefined) {
        return missing(reply);
      }
      if (input.data.parent_id === folderId) {
        return invalid(reply, "a folder cannot contain itself");
      }
      const parent =
        input.data.parent_id === undefined
          ? { ok: true as const, id: existing.parent_id }
          : await parentInProject(db, projectId, input.data.parent_id);
      if (!parent.ok) {
        return invalid(reply, parent.message);
      }
      const updated = await updateFolder(db.orm, projectId, folderId, {
        name: input.data.name ?? existing.name,
        parent_id: parent.id,
        position: input.data.position ?? existing.position,
        updated_at: Date.now(),
      });
      if (updated === undefined) {
        return missing(reply);
      }
      return toFolder(updated);
    },
  );

  app.delete<{ Params: { projectId: string; folderId: string } }>(
    "/api/projects/:projectId/folders/:folderId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const folderId = parseUuid(request.params.folderId);
      if (
        projectId === undefined ||
        folderId === undefined ||
        !(await deleteFolder(db.orm, projectId, folderId))
      ) {
        return missing(reply);
      }
      return reply.code(204).send();
    },
  );
}

function toFolder(row: FoldersTable) {
  return {
    id: row.id,
    project_id: row.project_id,
    parent_id: row.parent_id,
    name: row.name,
    position: row.position,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function parentInProject(
  db: AppDatabase,
  projectId: string,
  parentId: string | null,
): Promise<{ ok: true; id: string | null } | { ok: false; message: string }> {
  if (parentId === null) {
    return { ok: true, id: null };
  }
  const parent = await getFolder(db.orm, projectId, parentId);
  if (parent === undefined) {
    return { ok: false, message: "parent folder not found" };
  }
  return { ok: true, id: parent.id };
}

function hasField(value: object): boolean {
  return Object.values(value).some((item) => item !== undefined);
}
