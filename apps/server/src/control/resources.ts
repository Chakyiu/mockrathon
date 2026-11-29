import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import {
  deleteMock,
  deleteProject,
  getAsset,
  getAuthProfile,
  getFolder,
  getMock,
  getProject,
  getProjectBySlug,
  insertMember,
  insertMock,
  insertProject,
  listMocks,
  listProjects,
  updateMock,
  updateProject,
  type AppDatabase,
  type MocksTable,
  type ProjectsTable,
} from "@mockrathon/db";
import {
  mockCreateSchema,
  mockPatchSchema,
  mockStorage,
  parseUuid,
  projectCreateSchema,
  projectPatchSchema,
  type MockCreate,
  type MockPatch,
  type MockStorage,
  type ProjectCreate,
  type ProjectPatch,
  type ResponseHeader,
} from "@mockrathon/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { projectAssetDir } from "../runtime.js";
import { actorOf, visibleProjectIds } from "./access.js";
import { recordAudit } from "./audit.js";

export function registerProjectRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  dataDir: string,
): void {
  app.get("/api/projects", async (request, reply) => {
    const actor = actorOf(request);
    if (actor === undefined) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const rows = await listProjects(db.orm);
    const visible = visibleProjectIds(actor);
    const allowed = visible === "all" ? rows : rows.filter((row) => visible.has(row.id));
    return allowed.map(toProject);
  });

  app.post("/api/projects", async (request, reply) => {
    const actor = actorOf(request);
    if (actor === undefined) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const input = readJson(projectCreateSchema, request.body);
    if (!input.ok) {
      return invalid(reply, input.message);
    }
    if (await getProjectBySlug(db.orm, input.data.slug)) {
      return reply.code(409).send({ error: "slug_taken" });
    }
    const now = Date.now();
    const id = randomUUID();
    await db.orm.transaction().execute(async (trx) => {
      await insertProject(trx, {
        id,
        name: input.data.name,
        slug: input.data.slug,
        description: input.data.description ?? null,
        settings_json: JSON.stringify(input.data.settings ?? {}),
        created_at: now,
        updated_at: now,
      });
      await insertMember(trx, {
        project_id: id,
        user_id: actor.user.id,
        role: "owner",
        created_at: now,
      });
    });
    const row = await getProject(db.orm, id);
    if (row === undefined) {
      return missing(reply);
    }
    return reply.code(201).send(toProject(row));
  });

  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      return toProject(project);
    },
  );

  app.patch<{ Params: { projectId: string } }>(
    "/api/projects/:projectId",
    async (request, reply) => {
      const id = parseUuid(request.params.projectId);
      if (id === undefined) {
        return missing(reply);
      }
      const input = readJson(projectPatchSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      if (!hasField(input.data)) {
        return invalid(reply, "no fields");
      }
      if (input.data.slug !== undefined && (await slugTaken(db, input.data.slug, id))) {
        return reply.code(409).send({ error: "slug_taken" });
      }
      const updated = await updateProject(db.orm, id, projectPatch(input.data));
      if (updated === undefined) {
        return missing(reply);
      }
      await recordAudit(db, request, {
        action: input.data.settings !== undefined ? "settings.update" : "project.update",
        entityType: "project",
        entityId: updated.id,
        projectId: updated.id,
        metadata: { fields: Object.keys(input.data) },
      });
      return toProject(updated);
    },
  );

  app.delete<{ Params: { projectId: string } }>(
    "/api/projects/:projectId",
    async (request, reply) => {
      const id = parseUuid(request.params.projectId);
      if (id === undefined || !(await deleteProject(db.orm, id))) {
        return missing(reply);
      }
      await rm(projectAssetDir(dataDir, id), { recursive: true, force: true }).catch(
        () => undefined,
      );
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/mocks",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const rows = await listMocks(db.orm, project.id);
      return rows.map(toMock);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/mocks",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(mockCreateSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      const script = scriptFields(input.data.response_mode, input.data.script_source ?? null);
      if (!script.ok) {
        return invalid(reply, script.message);
      }
      if (script.response_mode === "script" && hasStaticBody(input.data)) {
        return invalid(reply, "script responses have no static body");
      }
      const stored =
        script.response_mode === "script"
          ? scriptBody()
          : mockStorage(input.data, "create");
      if (!stored.ok || stored.skip) {
        return invalid(reply, stored.ok ? "body or body_kind is required" : stored.message);
      }
      if (stored.asset_id !== null && (await getAsset(db.orm, project.id, stored.asset_id)) === undefined) {
        return invalid(reply, "asset not found");
      }
      const folder = await requireFolder(db, project.id, input.data.folder_id ?? null);
      if (!folder.ok) {
        return invalid(reply, folder.message);
      }
      const auth = await assignAuth(db, project.id, undefined, input.data, undefined);
      if (!auth.ok) {
        return invalid(reply, auth.message);
      }
      const now = Date.now();
      const row = await insertMock(
        db.orm,
        mockRow(project.id, input.data, stored, script, auth, now, folder.id),
      );
      await recordAudit(db, request, {
        action: "mock.create",
        entityType: "mock",
        entityId: row.id,
        projectId: project.id,
        metadata: { name: row.name, method: row.method, path_template: row.path_template },
      });
      return reply.code(201).send(toMock(row));
    },
  );

  app.get<{ Params: { projectId: string; mockId: string } }>(
    "/api/projects/:projectId/mocks/:mockId",
    async (request, reply) => {
      const mock = await findMock(db, request.params.projectId, request.params.mockId);
      if (mock === undefined) {
        return missing(reply);
      }
      return toMock(mock);
    },
  );

  app.patch<{ Params: { projectId: string; mockId: string } }>(
    "/api/projects/:projectId/mocks/:mockId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const mockId = parseUuid(request.params.mockId);
      if (projectId === undefined || mockId === undefined) {
        return missing(reply);
      }
      const input = readJson(mockPatchSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      if (!hasField(input.data)) {
        return invalid(reply, "no fields");
      }
      const existing = await getMock(db.orm, projectId, mockId);
      if (existing === undefined) {
        return missing(reply);
      }
      const mode =
        input.data.response_mode ?? (existing.response_mode === "script" ? "script" : "static");
      const source =
        input.data.script_source !== undefined ? input.data.script_source : existing.script_source;
      const script = scriptFields(mode, source);
      if (!script.ok) {
        return invalid(reply, script.message);
      }
      if (script.response_mode === "script" && hasStaticBody(input.data)) {
        return invalid(reply, "script responses have no static body");
      }
      const stored = mockStorage(input.data, "patch");
      if (!stored.ok) {
        return invalid(reply, stored.message);
      }
      if (script.response_mode === "static" && stored.skip && existing.response_mode === "script") {
        return invalid(reply, "body or body_kind is required");
      }
      if (
        !stored.skip &&
        stored.asset_id !== null &&
        (await getAsset(db.orm, projectId, stored.asset_id)) === undefined
      ) {
        return invalid(reply, "asset not found");
      }
      const patch = mockPatch(input.data);
      if (!stored.skip) {
        patch.body_kind = stored.body_kind;
        patch.body_text = stored.body_text;
        patch.asset_id = stored.asset_id;
      }
      patch.response_mode = script.response_mode;
      patch.script_source = script.script_source;
      if (script.response_mode === "script") {
        patch.body_kind = "empty";
        patch.body_text = null;
        patch.asset_id = null;
      }
      const auth = await assignAuth(db, projectId, mockId, input.data, existing);
      if (!auth.ok) {
        return invalid(reply, auth.message);
      }
      if (auth.touched) {
        patch.auth_mode = auth.auth_mode;
        patch.auth_profile_id = auth.auth_profile_id;
      }
      if (input.data.folder_id !== undefined) {
        const folder = await requireFolder(db, projectId, input.data.folder_id);
        if (!folder.ok) {
          return invalid(reply, folder.message);
        }
        patch.folder_id = folder.id;
      }
      const updated = await updateMock(db.orm, projectId, mockId, patch);
      if (updated === undefined) {
        return missing(reply);
      }
      await recordAudit(db, request, {
        action: "mock.update",
        entityType: "mock",
        entityId: updated.id,
        projectId,
        metadata: { name: updated.name, method: updated.method, path_template: updated.path_template },
      });
      return toMock(updated);
    },
  );

  app.delete<{ Params: { projectId: string; mockId: string } }>(
    "/api/projects/:projectId/mocks/:mockId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const mockId = parseUuid(request.params.mockId);
      if (projectId === undefined || mockId === undefined) {
        return missing(reply);
      }
      const existing = await getMock(db.orm, projectId, mockId);
      if (existing === undefined || !(await deleteMock(db.orm, projectId, mockId))) {
        return missing(reply);
      }
      await recordAudit(db, request, {
        action: "mock.delete",
        entityType: "mock",
        entityId: existing.id,
        projectId,
        metadata: { name: existing.name, method: existing.method, path_template: existing.path_template },
      });
      return reply.code(204).send();
    },
  );
}

const HANDLE_FN = /function\s+handle\s*\(/;

function scriptBody(): Extract<MockStorage, { ok: true; skip: false }> {
  return { ok: true, skip: false, body_kind: "empty", body_text: null, asset_id: null };
}

function scriptFields(
  mode: "static" | "script",
  source: string | null,
):
  | { ok: true; response_mode: "static" | "script"; script_source: string | null }
  | { ok: false; message: string } {
  if (mode === "static") {
    if (source !== null && source.trim() !== "") {
      return { ok: false, message: "script_source is only for script mode" };
    }
    return { ok: true, response_mode: "static", script_source: null };
  }
  if (source === null || !HANDLE_FN.test(source)) {
    return { ok: false, message: "script_source must define function handle" };
  }
  return { ok: true, response_mode: "script", script_source: source };
}

function hasStaticBody(input: {
  body?: unknown;
  body_text?: unknown;
  asset_id?: unknown;
  body_kind?: string;
}): boolean {
  return (
    input.body !== undefined ||
    input.body_text !== undefined ||
    input.asset_id !== undefined ||
    (input.body_kind !== undefined && input.body_kind !== "empty")
  );
}

function mockRow(
  projectId: string,
  input: MockCreate,
  stored: Extract<MockStorage, { ok: true; skip: false }>,
  script: { response_mode: "static" | "script"; script_source: string | null },
  auth: { auth_mode: "inherit" | "profile"; auth_profile_id: string | null },
  now: number,
  folderId: string | null,
): MocksTable {
  return {
    id: randomUUID(),
    project_id: projectId,
    folder_id: folderId,
    name: input.name,
    description: input.description ?? null,
    enabled: input.enabled ? 1 : 0,
    case_enabled: input.case_enabled ? 1 : 0,
    method: input.method,
    path_template: input.path_template,
    priority: input.priority,
    match_query_json: predicatesJson(input.match_query),
    match_headers_json: predicatesJson(input.match_headers),
    match_body_json:
      input.match_body === undefined || input.match_body === null
        ? null
        : JSON.stringify(input.match_body),
    delay_ms: input.delay_ms,
    response_status: input.response_status,
    response_headers_json: JSON.stringify(input.response_headers),
    body_kind: stored.body_kind,
    body_text: stored.body_text,
    asset_id: stored.asset_id,
    response_mode: script.response_mode,
    script_source: script.script_source,
    auth_mode: auth.auth_mode,
    auth_profile_id: auth.auth_profile_id,
    created_at: now,
    updated_at: now,
  };
}

function projectPatch(input: ProjectPatch): Partial<Omit<ProjectsTable, "id" | "created_at">> {
  const patch: Partial<Omit<ProjectsTable, "id" | "created_at">> = {
    updated_at: Date.now(),
  };
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.slug !== undefined) {
    patch.slug = input.slug;
  }
  if (input.description !== undefined) {
    patch.description = input.description;
  }
  if (input.settings !== undefined) {
    patch.settings_json = JSON.stringify(input.settings);
  }
  return patch;
}

function mockPatch(input: MockPatch): Partial<Omit<MocksTable, "id" | "project_id" | "created_at">> {
  const patch: Partial<Omit<MocksTable, "id" | "project_id" | "created_at">> = {
    updated_at: Date.now(),
  };
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.description !== undefined) {
    patch.description = input.description;
  }
  if (input.method !== undefined) {
    patch.method = input.method;
  }
  if (input.path_template !== undefined) {
    patch.path_template = input.path_template;
  }
  if (input.priority !== undefined) {
    patch.priority = input.priority;
  }
  if (input.delay_ms !== undefined) {
    patch.delay_ms = input.delay_ms;
  }
  if (input.response_status !== undefined) {
    patch.response_status = input.response_status;
  }
  if (input.response_headers !== undefined) {
    patch.response_headers_json = JSON.stringify(input.response_headers);
  }
  if (input.match_query !== undefined) {
    patch.match_query_json = predicatesJson(input.match_query);
  }
  if (input.match_headers !== undefined) {
    patch.match_headers_json = predicatesJson(input.match_headers);
  }
  if (input.match_body !== undefined) {
    patch.match_body_json = input.match_body === null ? null : JSON.stringify(input.match_body);
  }
  if (input.enabled !== undefined) {
    patch.enabled = input.enabled ? 1 : 0;
  }
  if (input.case_enabled !== undefined) {
    patch.case_enabled = input.case_enabled ? 1 : 0;
  }
  return patch;
}

function predicatesJson(
  predicates: { name: string; op: string; value?: string }[] | undefined,
): string | null {
  if (predicates === undefined || predicates.length === 0) {
    return null;
  }
  return JSON.stringify(predicates);
}

export function toProject(row: ProjectsTable) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    settings: readJsonValue(row.settings_json, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toMock(row: MocksTable) {
  return {
    id: row.id,
    project_id: row.project_id,
    name: row.name,
    description: row.description,
    folder_id: row.folder_id,
    enabled: row.enabled === 1,
    case_enabled: row.case_enabled === 1,
    method: row.method,
    path_template: row.path_template,
    priority: row.priority,
    delay_ms: row.delay_ms,
    response_status: row.response_status,
    response_headers: readJsonValue(row.response_headers_json, []) as ResponseHeader[],
    body: row.body_kind === "json" ? readJsonValue(row.body_text, null) : null,
    body_text: row.body_kind === "xml" || row.body_kind === "text" ? row.body_text : null,
    body_kind: row.body_kind,
    asset_id: row.asset_id,
    match_query: readJsonValue(row.match_query_json, []),
    match_headers: readJsonValue(row.match_headers_json, []),
    match_body: readJsonValue(row.match_body_json, null),
    response_mode: row.response_mode,
    script_source: row.script_source,
    auth_mode: row.auth_mode,
    auth_profile_id: row.auth_profile_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function assignAuth(
  db: AppDatabase,
  projectId: string,
  mockId: string | undefined,
  input: { auth_mode?: "inherit" | "profile"; auth_profile_id?: string | null },
  existing: { auth_mode: string; auth_profile_id: string | null } | undefined,
): Promise<
  | { ok: true; touched: boolean; auth_mode: "inherit" | "profile"; auth_profile_id: string | null }
  | { ok: false; message: string }
> {
  const mentioned = input.auth_mode !== undefined || input.auth_profile_id !== undefined;
  if (!mentioned) {
    return {
      ok: true,
      touched: false,
      auth_mode: existing?.auth_mode === "profile" ? "profile" : "inherit",
      auth_profile_id: existing?.auth_profile_id ?? null,
    };
  }
  const mode = input.auth_mode ?? (existing?.auth_mode === "profile" ? "profile" : "inherit");
  const profileId =
    input.auth_profile_id !== undefined
      ? input.auth_profile_id
      : mode === "inherit"
        ? null
        : (existing?.auth_profile_id ?? null);
  if (mode === "inherit") {
    if (profileId !== null) {
      return { ok: false, message: "inherit does not use auth_profile_id" };
    }
    return { ok: true, touched: true, auth_mode: "inherit", auth_profile_id: null };
  }
  if (profileId === null) {
    return { ok: false, message: "auth_profile_id is required" };
  }
  if (mockId === undefined) {
    return { ok: false, message: "set the auth profile after the mock exists" };
  }
  const profile = await getAuthProfile(db.orm, projectId, profileId);
  if (profile === undefined || profile.mock_id !== mockId) {
    return { ok: false, message: "auth profile is not owned by this mock" };
  }
  return { ok: true, touched: true, auth_mode: "profile", auth_profile_id: profileId };
}

export async function findProject(
  db: AppDatabase,
  projectId: string,
): Promise<ProjectsTable | undefined> {
  const id = parseUuid(projectId);
  if (id === undefined) {
    return undefined;
  }
  return getProject(db.orm, id);
}

async function findMock(
  db: AppDatabase,
  projectId: string,
  mockId: string,
): Promise<MocksTable | undefined> {
  const project = parseUuid(projectId);
  const mock = parseUuid(mockId);
  if (project === undefined || mock === undefined) {
    return undefined;
  }
  return getMock(db.orm, project, mock);
}

async function requireFolder(
  db: AppDatabase,
  projectId: string,
  folderId: string | null,
): Promise<{ ok: true; id: string | null } | { ok: false; message: string }> {
  if (folderId === null) {
    return { ok: true, id: null };
  }
  const folder = await getFolder(db.orm, projectId, folderId);
  if (folder === undefined) {
    return { ok: false, message: "folder not found" };
  }
  return { ok: true, id: folder.id };
}

async function slugTaken(db: AppDatabase, slug: string, id: string): Promise<boolean> {
  const existing = await getProjectBySlug(db.orm, slug);
  return existing !== undefined && existing.id !== id;
}

function hasField(value: object): boolean {
  return Object.values(value).some((item) => item !== undefined);
}

function readJsonValue(text: string | null, fallback: unknown): unknown {
  if (text === null) {
    return fallback;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fallback;
  }
}

type JsonSchema<T> = {
  safeParse: (data: unknown) =>
    | { success: true; data: T }
    | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
};

export function readJson<T>(
  schema: JsonSchema<T>,
  body: unknown,
): { ok: true; data: T } | { ok: false; message: string } {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues
        .map((issue) => {
          const issuePath = issue.path.map(String).join(".");
          return issuePath === "" ? issue.message : `${issuePath}: ${issue.message}`;
        })
        .join("; "),
    };
  }
  return { ok: true, data: parsed.data };
}

export function invalid(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: "invalid_request", message });
}

export function missing(reply: FastifyReply) {
  return reply.code(404).send({ error: "not_found" });
}
