import { createHash, randomUUID } from "node:crypto";
import { readFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  getProjectBySlug,
  insertAsset,
  insertAuthProfile,
  insertFolder,
  insertMember,
  insertMock,
  insertProject,
  listAssets,
  listAuthProfiles,
  listFolders,
  listMocks,
  listAuditLogs,
  listOauthClients,
  listProjects,
  summarizeRequests,
  type AppDatabase,
  type AuthProfilesTable,
  type FoldersTable,
  type MocksTable,
} from "@mockrathon/db";
import {
  mockCreateSchema,
  mockStorage,
  parseAuthConfig,
  parseUuid,
  projectCreateSchema,
} from "@mockrathon/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { parse as parseYaml } from "yaml";
import { assetFile, projectAssetDir } from "../runtime.js";
import { actorOf } from "./access.js";
import { managedProjectIds, recordAudit } from "./audit.js";
import { loadInstallSettings } from "./install-settings.js";
import { planOpenApi, type PlannedMock } from "./openapi.js";
import { findProject, invalid, missing, toMock, toProject } from "./resources.js";
import { isZip, unzipStore, zipStore } from "./zip-store.js";

const FORMAT = "mockrathon.workspace.v1";
const WINDOW_MS = 24 * 60 * 60 * 1000;
const HANDLE_FN = /function\s+handle\s*\(/;

export function registerTransferRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  dataDir: string,
): void {
  app.addContentTypeParser(
    ["application/yaml", "text/yaml", "application/x-yaml", "text/x-yaml"],
    { parseAs: "string" },
    (_request, body, done) => {
      done(null, body);
    },
  );
  app.addContentTypeParser(
    ["application/zip", "application/x-zip-compressed"],
    { parseAs: "buffer" },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/import/openapi",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const document = await readDocument(request);
      if (!document.ok) {
        return invalid(reply, document.message);
      }
      const plan = planOpenApi(document.value);
      if (!plan.ok) {
        return invalid(reply, plan.message);
      }
      const existing = await listMocks(db.orm, project.id);
      const seen = new Set(existing.map((mock) => `${mock.method} ${mock.path_template}`));
      const skipped = [...plan.skipped];
      const accepted: PlannedMock[] = [];
      for (const mock of plan.mocks) {
        const key = `${mock.method} ${mock.path_template}`;
        if (seen.has(key)) {
          skipped.push({
            method: mock.method,
            path: mock.path_template,
            reason: "method and path already exist",
          });
          continue;
        }
        seen.add(key);
        accepted.push(mock);
      }
      const folders = await listFolders(db.orm, project.id);
      const folderIdByName = new Map(folders.map((folder) => [folder.name, folder.id]));
      const now = Date.now();
      const newFolders: FoldersTable[] = [];
      for (const mock of accepted) {
        if (mock.tag === null || folderIdByName.has(mock.tag)) {
          continue;
        }
        const id = randomUUID();
        folderIdByName.set(mock.tag, id);
        newFolders.push({
          id,
          project_id: project.id,
          parent_id: null,
          name: mock.tag,
          position: folders.length + newFolders.length,
          created_at: now,
          updated_at: now,
        });
      }
      const rows = accepted.map((mock) =>
        rowFromPlan(project.id, mock.tag === null ? null : (folderIdByName.get(mock.tag) ?? null), mock, now),
      );
      await db.orm.transaction().execute(async (trx) => {
        for (const folder of newFolders) {
          await insertFolder(trx, folder);
        }
        for (const row of rows) {
          await insertMock(trx, row);
        }
      });
      await recordAudit(db, request, {
        action: "openapi.import",
        entityType: "project",
        entityId: project.id,
        projectId: project.id,
        metadata: { created: rows.length, skipped: skipped.length },
      });
      return {
        created: rows.map((row, index) => ({
          id: row.id,
          method: row.method,
          path_template: row.path_template,
          name: row.name,
          folder: accepted[index]?.tag ?? null,
        })),
        skipped,
        suggestions: plan.suggestions,
      };
    },
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/export",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const [folders, mocks, profiles, clients, assets] = await Promise.all([
        listFolders(db.orm, project.id),
        listMocks(db.orm, project.id),
        listAuthProfiles(db.orm, project.id),
        listOauthClients(db.orm, project.id),
        listAssets(db.orm, project.id),
      ]);
      const document = {
        format: FORMAT,
        project: {
          name: project.name,
          slug: project.slug,
          description: project.description,
          settings: readJson(project.settings_json, {}),
        },
        folders: folders.map((folder) => ({
          id: folder.id,
          parent_id: folder.parent_id,
          name: folder.name,
          position: folder.position,
        })),
        mocks: mocks.map(exportMock),
        auth_profiles: profiles.map((profile) => ({
          id: profile.id,
          mock_id: profile.mock_id,
          name: profile.name,
          kind: profile.kind,
          config: readJson(profile.config_json, {}),
        })),
        oauth_clients: clients.map((client) => ({
          client_id: client.client_id,
          redirect_uris: readJson(client.redirect_uris_json, []),
        })),
        assets: assets.map((asset) => ({
          id: asset.id,
          filename: asset.filename,
          content_type: asset.content_type,
          byte_size: asset.byte_size,
          sha256: asset.sha256,
        })),
      };
      let zip: Buffer | undefined;
      if (assets.length > 0) {
        const files = [{ name: "workspace.json", data: Buffer.from(JSON.stringify(document)) }];
        for (const asset of assets) {
          try {
            files.push({
              name: `assets/${asset.id}`,
              data: await readFile(assetFile(dataDir, project.id, asset.id)),
            });
          } catch {
            return reply.code(409).send({
              error: "asset_missing",
              message: `Missing file for ${asset.filename}.`,
            });
          }
        }
        zip = zipStore(files);
      }
      await recordAudit(db, request, {
        action: "workspace.export",
        entityType: "project",
        entityId: project.id,
        projectId: project.id,
        metadata: { mocks: mocks.length, assets: assets.length },
      });
      if (zip === undefined) {
        return reply
          .type("application/json")
          .header("content-disposition", contentDisposition(`${project.slug}.mockrathon.json`))
          .send(document);
      }
      return reply
        .type("application/zip")
        .header("content-disposition", contentDisposition(`${project.slug}.mockrathon.zip`))
        .send(zip);
    },
  );

  app.post("/api/projects/import", async (request, reply) => {
    const actor = actorOf(request);
    if (actor === undefined) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const packed = await readPacked(request);
    if (!packed.ok) {
      return invalid(reply, packed.message);
    }
    const workspace = readWorkspace(packed.document);
    if (!workspace.ok) {
      return invalid(reply, workspace.message);
    }
    const cap = (await loadInstallSettings(db)).max_asset_bytes;
    const projectId = randomUUID();
    const assetMap = new Map<string, { id: string; bytes: Buffer; filename: string; content_type: string; sha256: string }>();
    const skipped: { entity: string; name: string; reason: string }[] = [];
    try {
      for (const asset of workspace.assets) {
        const bytes = packed.files.get(`assets/${asset.id}`);
        if (bytes === undefined) {
          skipped.push({ entity: "asset", name: asset.filename, reason: "bytes missing" });
          continue;
        }
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        if (sha256 !== asset.sha256 || bytes.length !== asset.byte_size) {
          skipped.push({ entity: "asset", name: asset.filename, reason: "checksum mismatch" });
          continue;
        }
        if (bytes.length > cap) {
          skipped.push({ entity: "asset", name: asset.filename, reason: "file is too large" });
          continue;
        }
        const id = randomUUID();
        assetMap.set(asset.id, {
          id,
          bytes,
          filename: safeFilename(asset.filename),
          content_type: safeContentType(asset.content_type),
          sha256,
        });
      }
      for (const stored of assetMap.values()) {
        const destination = assetFile(dataDir, projectId, stored.id);
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, stored.bytes);
      }
      const imported = await db.orm.transaction().execute(async (trx) => {
        const now = Date.now();
        const slug = await freeSlug(trx, workspace.project.slug);
        await insertProject(trx, {
          id: projectId,
          name: workspace.project.name,
          slug,
          description: workspace.project.description,
          settings_json: JSON.stringify(workspace.project.settings),
          created_at: now,
          updated_at: now,
        });
        await insertMember(trx, {
          project_id: projectId,
          user_id: actor.user.id,
          role: "owner",
          created_at: now,
        });
        const folderMap = new Map<string, string>();
        for (const folder of orderFolders(workspace.folders)) {
          const id = randomUUID();
          folderMap.set(folder.id, id);
          const parent = folder.parent_id === null ? null : (folderMap.get(folder.parent_id) ?? null);
          await insertFolder(trx, {
            id,
            project_id: projectId,
            parent_id: parent,
            name: folder.name,
            position: folder.position,
            created_at: now,
            updated_at: now,
          });
        }
        for (const [oldId, stored] of assetMap) {
          await insertAsset(trx, {
            id: stored.id,
            project_id: projectId,
            filename: stored.filename,
            content_type: stored.content_type,
            byte_size: stored.bytes.length,
            sha256: stored.sha256,
            storage_key: `assets/${projectId}/${stored.id}`,
            created_at: now,
          });
          void oldId;
        }
        const built = workspace.mocks.flatMap((mock) => {
          const row = buildMock(projectId, mock, folderMap, assetMap, now);
          if (!row.ok) {
            skipped.push({ entity: "mock", name: mockLabel(mock), reason: row.reason });
            return [];
          }
          return [row];
        });
        const profileMap = new Map<string, string>();
        const mockIds = new Map(built.map((row) => [row.oldId, row.row.id]));
        let defaultProfile = false;
        for (const profile of workspace.profiles) {
          const parsed = buildProfile(projectId, profile, mockIds, now);
          if (!parsed.ok) {
            skipped.push({ entity: "auth_profile", name: profileLabel(profile), reason: parsed.reason });
            continue;
          }
          if (parsed.row.mock_id === null) {
            if (defaultProfile) {
              skipped.push({
                entity: "auth_profile",
                name: parsed.row.name,
                reason: "project already has a default profile",
              });
              continue;
            }
            defaultProfile = true;
          }
          profileMap.set(parsed.oldId, parsed.row.id);
          await insertAuthProfile(trx, parsed.row);
        }
        let created = 0;
        for (const row of built) {
          const profileId =
            row.authProfileId === null ? null : (profileMap.get(row.authProfileId) ?? null);
          row.row.auth_mode = profileId === null ? "inherit" : "profile";
          row.row.auth_profile_id = profileId;
          await insertMock(trx, row.row);
          created += 1;
        }
        const project = await trx
          .selectFrom("projects")
          .selectAll()
          .where("id", "=", projectId)
          .executeTakeFirst();
        return { project, created };
      });
      if (imported.project === undefined) {
        throw new Error("imported project missing");
      }
      await recordAudit(db, request, {
        action: "workspace.import",
        entityType: "project",
        entityId: imported.project.id,
        projectId: imported.project.id,
        metadata: { created_mocks: imported.created, skipped: skipped.length },
      });
      return reply.code(201).send({
        project: toProject(imported.project),
        created_mocks: imported.created,
        skipped,
        oauth_clients_omitted: workspace.oauthClients,
      });
    } catch (error) {
      await rm(projectAssetDir(dataDir, projectId), { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  });

  app.get<{
    Querystring: {
      project_id?: string;
      actor_user_id?: string;
      action?: string;
      from?: string;
      to?: string;
      limit?: string;
    };
  }>("/api/audit-logs", async (request, reply) => {
    const actor = actorOf(request);
    if (actor === undefined) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const scope = managedProjectIds(actor);
    const projectId = readOptionalUuid(request.query.project_id);
    if (projectId === "invalid") {
      return invalid(reply, "project_id is invalid");
    }
    if (projectId !== undefined && scope !== "all" && !scope.includes(projectId)) {
      return reply.code(403).send({ error: "forbidden" });
    }
    const actorUserId = readOptionalUuid(request.query.actor_user_id);
    if (actorUserId === "invalid") {
      return invalid(reply, "actor_user_id is invalid");
    }
    const action = readAction(request.query.action);
    if (action === "invalid") {
      return invalid(reply, "action is invalid");
    }
    const from = readTime(request.query.from);
    const to = readTime(request.query.to);
    if (from === "invalid" || to === "invalid") {
      return invalid(reply, "from and to must be unix milliseconds");
    }
    const limit = readLimit(request.query.limit);
    if (limit === undefined) {
      return invalid(reply, "limit must be from 1 to 200");
    }
    const rows = await listAuditLogs(db.orm, {
      projectIds: scope,
      projectId,
      actorUserId,
      action,
      from,
      to,
      limit,
    });
    return rows.map((row) => ({
      id: row.id,
      actor_user_id: row.actor_user_id,
      actor_display_name: row.actor_display_name,
      project_id: row.project_id,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      metadata: readJson(row.metadata_json, null),
      created_at: row.created_at,
    }));
  });

  app.get("/api/metrics/summary", async (request, reply) => {
    const actor = actorOf(request);
    if (actor === undefined) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const scope = managedProjectIds(actor);
    const since = Date.now() - WINDOW_MS;
    const [summary, projects] = await Promise.all([
      summarizeRequests(db.orm, since, scope),
      listProjects(db.orm),
    ]);
    const names = new Map(projects.map((project) => [project.id, project.name]));
    const other = Math.max(
      0,
      summary.count - summary.status_2xx - summary.status_3xx - summary.status_4xx - summary.status_5xx,
    );
    return {
      window: "24h",
      since,
      count: summary.count,
      matched: summary.matched,
      unmatched: summary.unmatched,
      match_rate: summary.count === 0 ? null : summary.matched / summary.count,
      mean_duration_ms: summary.mean_duration_ms,
      status_class: {
        "2xx": summary.status_2xx,
        "3xx": summary.status_3xx,
        "4xx": summary.status_4xx,
        "5xx": summary.status_5xx,
        other,
      },
      script_stops: summary.script_stops,
      workspaces: scope === "all" ? projects.length : scope.length,
      busiest: summary.busiest.map((route) => ({
        method: route.method,
        path: route.path,
        project_id: route.project_id,
        project_name: names.get(route.project_id) ?? "Workspace",
        count: route.count,
      })),
    };
  });
}

function rowFromPlan(projectId: string, folderId: string | null, plan: PlannedMock, now: number): MocksTable {
  const stored =
    plan.body_kind === "empty"
      ? { body_kind: "empty" as const, body_text: null }
      : plan.body_kind === "json"
        ? { body_kind: "json" as const, body_text: JSON.stringify(plan.body ?? {}) }
        : { body_kind: plan.body_kind, body_text: plan.body_text ?? "" };
  return {
    id: randomUUID(),
    project_id: projectId,
    folder_id: folderId,
    name: plan.name,
    description: null,
    enabled: 1,
    case_enabled: 1,
    method: plan.method,
    path_template: plan.path_template,
    priority: 0,
    match_query_json: null,
    match_headers_json: null,
    match_body_json: null,
    delay_ms: 0,
    response_status: plan.status,
    response_headers_json: JSON.stringify(plan.headers),
    body_kind: stored.body_kind,
    body_text: stored.body_text,
    asset_id: null,
    response_mode: "static",
    script_source: null,
    auth_mode: "inherit",
    auth_profile_id: null,
    created_at: now,
    updated_at: now,
  };
}

function exportMock(row: MocksTable) {
  const mock = toMock(row);
  return {
    id: mock.id,
    folder_id: mock.folder_id,
    name: mock.name,
    description: mock.description,
    enabled: mock.enabled,
    case_enabled: mock.case_enabled,
    method: mock.method,
    path_template: mock.path_template,
    priority: mock.priority,
    delay_ms: mock.delay_ms,
    response_status: mock.response_status,
    response_headers: mock.response_headers,
    body_kind: mock.body_kind,
    body: mock.body,
    body_text: mock.body_text,
    asset_id: mock.asset_id,
    match_query: mock.match_query,
    match_headers: mock.match_headers,
    match_body: mock.match_body,
    response_mode: mock.response_mode,
    script_source: mock.script_source,
    auth_mode: mock.auth_mode,
    auth_profile_id: mock.auth_profile_id,
  };
}

type WorkspaceProject = {
  name: string;
  slug: string;
  description: string | null;
  settings: Record<string, unknown>;
};

type WorkspaceFolder = { id: string; parent_id: string | null; name: string; position: number };

type WorkspaceAsset = {
  id: string;
  filename: string;
  content_type: string;
  byte_size: number;
  sha256: string;
};

function readWorkspace(value: unknown):
  | {
      ok: true;
      project: WorkspaceProject;
      folders: WorkspaceFolder[];
      mocks: unknown[];
      profiles: unknown[];
      assets: WorkspaceAsset[];
      oauthClients: number;
    }
  | { ok: false; message: string } {
  const root = asRecord(value);
  if (root === undefined) {
    return { ok: false, message: "workspace file must be an object" };
  }
  if (root.format !== FORMAT) {
    return { ok: false, message: "unsupported workspace format" };
  }
  const project = asRecord(root.project);
  if (project === undefined || typeof project.name !== "string" || project.name.trim() === "") {
    return { ok: false, message: "project name is required" };
  }
  const slug = typeof project.slug === "string" && slugOk(project.slug) ? project.slug : slugify(project.name);
  const parsed = projectCreateSchema.safeParse({
    name: project.name,
    slug,
    description: project.description ?? null,
    settings: project.settings ?? {},
  });
  if (!parsed.success) {
    return { ok: false, message: "project settings are invalid" };
  }
  if (!Array.isArray(root.folders) || root.folders.length > 500) {
    return { ok: false, message: "folders must be a list" };
  }
  if (!Array.isArray(root.mocks) || root.mocks.length > 2000) {
    return { ok: false, message: "mocks must be a list" };
  }
  if (!Array.isArray(root.auth_profiles) || root.auth_profiles.length > 500) {
    return { ok: false, message: "auth_profiles must be a list" };
  }
  if (!Array.isArray(root.assets) || root.assets.length > 200) {
    return { ok: false, message: "assets must be a list" };
  }
  if (root.oauth_clients !== undefined && !Array.isArray(root.oauth_clients)) {
    return { ok: false, message: "oauth_clients must be a list" };
  }
  const folders: WorkspaceFolder[] = [];
  for (const item of root.folders) {
    const folder = asRecord(item);
    if (
      folder === undefined ||
      parseUuid(String(folder.id ?? "")) === undefined ||
      typeof folder.name !== "string" ||
      folder.name.trim() === "" ||
      folder.name.trim().length > 200
    ) {
      return { ok: false, message: "a folder is invalid" };
    }
    const parent = folder.parent_id ?? null;
    if (parent !== null && parseUuid(String(parent)) === undefined) {
      return { ok: false, message: "a folder parent is invalid" };
    }
    const position = folder.position === undefined ? 0 : folder.position;
    if (typeof position !== "number" || !Number.isInteger(position)) {
      return { ok: false, message: "a folder position is invalid" };
    }
    folders.push({
      id: String(folder.id),
      parent_id: parent === null ? null : String(parent),
      name: folder.name.trim(),
      position,
    });
  }
  const assets: WorkspaceAsset[] = [];
  for (const item of root.assets) {
    const asset = asRecord(item);
    if (
      asset === undefined ||
      parseUuid(String(asset.id ?? "")) === undefined ||
      typeof asset.filename !== "string" ||
      typeof asset.content_type !== "string" ||
      typeof asset.byte_size !== "number" ||
      typeof asset.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(asset.sha256)
    ) {
      return { ok: false, message: "an asset is invalid" };
    }
    assets.push({
      id: String(asset.id),
      filename: asset.filename,
      content_type: asset.content_type,
      byte_size: asset.byte_size,
      sha256: asset.sha256,
    });
  }
  return {
    ok: true,
    project: {
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: parsed.data.description ?? null,
      settings: parsed.data.settings ?? {},
    },
    folders,
    mocks: root.mocks,
    profiles: root.auth_profiles,
    assets,
    oauthClients: Array.isArray(root.oauth_clients) ? root.oauth_clients.length : 0,
  };
}

function orderFolders(folders: WorkspaceFolder[]): WorkspaceFolder[] {
  const pending = [...folders];
  const ordered: WorkspaceFolder[] = [];
  const seen = new Set<string>();
  const known = new Set(folders.map((folder) => folder.id));
  let guard = 0;
  while (pending.length > 0 && guard < folders.length + 1) {
    guard += 1;
    for (let index = 0; index < pending.length; ) {
      const folder = pending[index];
      if (folder === undefined) {
        break;
      }
      const parentReady =
        folder.parent_id === null || seen.has(folder.parent_id) || !known.has(folder.parent_id);
      if (parentReady) {
        ordered.push(folder);
        seen.add(folder.id);
        pending.splice(index, 1);
      } else {
        index += 1;
      }
    }
  }
  for (const folder of pending) {
    ordered.push({ ...folder, parent_id: null });
  }
  return ordered;
}

function buildMock(
  projectId: string,
  raw: unknown,
  folders: Map<string, string>,
  assets: Map<string, { id: string }>,
  now: number,
):
  | { ok: true; oldId: string; authProfileId: string | null; row: MocksTable }
  | { ok: false; reason: string } {
  const record = asRecord(raw);
  if (record === undefined) {
    return { ok: false, reason: "mock must be an object" };
  }
  const input: Record<string, unknown> = {
    name: record.name,
    description: record.description ?? null,
    method: record.method,
    path_template: record.path_template,
    priority: record.priority ?? 0,
    delay_ms: record.delay_ms ?? 0,
    response_status: record.response_status ?? 200,
    response_headers: record.response_headers ?? [],
    enabled: record.enabled ?? true,
    case_enabled: record.case_enabled ?? true,
    response_mode: record.response_mode === "script" ? "script" : "static",
  };
  if (typeof record.folder_id === "string") {
    const folderId = folders.get(record.folder_id);
    if (folderId !== undefined) {
      input.folder_id = folderId;
    }
  }
  if (input.response_mode === "script") {
    input.script_source = record.script_source;
  } else if (record.body_kind === "binary") {
    input.body_kind = "binary";
    input.asset_id = typeof record.asset_id === "string" ? assets.get(record.asset_id)?.id : undefined;
    if (input.asset_id === undefined) {
      return { ok: false, reason: "asset missing" };
    }
  } else if (record.body_kind === "xml" || record.body_kind === "text") {
    input.body_kind = record.body_kind;
    input.body_text = record.body_text;
  } else if (record.body_kind === "empty") {
    input.body_kind = "empty";
  } else {
    input.body_kind = "json";
    input.body = "body" in record ? record.body : {};
  }
  if (record.match_query !== undefined) {
    input.match_query = record.match_query;
  }
  if (record.match_headers !== undefined) {
    input.match_headers = record.match_headers;
  }
  if (record.match_body !== undefined) {
    input.match_body = record.match_body;
  }
  const parsed = mockCreateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues[0]?.message ?? "invalid mock" };
  }
  const script = scriptFields(parsed.data.response_mode, parsed.data.script_source ?? null);
  if (!script.ok) {
    return { ok: false, reason: script.message };
  }
  const stored =
    script.response_mode === "script"
      ? { ok: true as const, skip: false as const, body_kind: "empty" as const, body_text: null, asset_id: null }
      : mockStorage(parsed.data, "create");
  if (!stored.ok || stored.skip) {
    return { ok: false, reason: stored.ok ? "body is required" : stored.message };
  }
  const oldId = typeof record.id === "string" && parseUuid(record.id) !== undefined ? record.id : randomUUID();
  return {
    ok: true,
    oldId,
    authProfileId:
      record.auth_mode === "profile" && typeof record.auth_profile_id === "string"
        ? record.auth_profile_id
        : null,
    row: {
      id: randomUUID(),
      project_id: projectId,
      folder_id: parsed.data.folder_id ?? null,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      enabled: parsed.data.enabled ? 1 : 0,
      case_enabled: parsed.data.case_enabled ? 1 : 0,
      method: parsed.data.method,
      path_template: parsed.data.path_template,
      priority: parsed.data.priority,
      match_query_json: jsonOrNull(parsed.data.match_query),
      match_headers_json: jsonOrNull(parsed.data.match_headers),
      match_body_json:
        parsed.data.match_body === undefined || parsed.data.match_body === null
          ? null
          : JSON.stringify(parsed.data.match_body),
      delay_ms: parsed.data.delay_ms,
      response_status: parsed.data.response_status,
      response_headers_json: JSON.stringify(parsed.data.response_headers),
      body_kind: stored.body_kind,
      body_text: stored.body_text,
      asset_id: stored.asset_id,
      response_mode: script.response_mode,
      script_source: script.script_source,
      auth_mode: "inherit",
      auth_profile_id: null,
      created_at: now,
      updated_at: now,
    },
  };
}

function buildProfile(
  projectId: string,
  raw: unknown,
  mockIds: Map<string, string>,
  now: number,
): { ok: true; oldId: string; row: AuthProfilesTable } | { ok: false; reason: string } {
  const record = asRecord(raw);
  if (record === undefined || typeof record.name !== "string" || typeof record.kind !== "string") {
    return { ok: false, reason: "auth profile is invalid" };
  }
  const name = record.name.trim();
  if (name === "" || name.length > 200) {
    return { ok: false, reason: "auth profile name is invalid" };
  }
  const oldId = typeof record.id === "string" ? record.id : "";
  if (parseUuid(oldId) === undefined) {
    return { ok: false, reason: "auth profile id is invalid" };
  }
  const config = parseAuthConfig(record.kind, record.config ?? {});
  if (!config.ok) {
    return { ok: false, reason: config.message };
  }
  let mockId: string | null = null;
  if (typeof record.mock_id === "string") {
    const mapped = mockIds.get(record.mock_id);
    if (mapped === undefined) {
      return { ok: false, reason: "mock missing" };
    }
    mockId = mapped;
  }
  return {
    ok: true,
    oldId,
    row: {
      id: randomUUID(),
      project_id: projectId,
      mock_id: mockId,
      name,
      kind: record.kind,
      config_json: JSON.stringify(config.config),
      created_at: now,
      updated_at: now,
    },
  };
}

function scriptFields(
  mode: "static" | "script",
  source: string | null,
): { ok: true; response_mode: "static" | "script"; script_source: string | null } | { ok: false; message: string } {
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

async function freeSlug(
  db: Parameters<typeof getProjectBySlug>[0],
  preferred: string,
): Promise<string> {
  const root = slugOk(preferred) ? preferred : slugify(preferred);
  for (let n = 0; n < 100; n += 1) {
    const suffix = n === 0 ? "" : `-${n + 1}`;
    const slug = `${root.slice(0, 63 - suffix.length)}${suffix}`;
    if (!slugOk(slug)) {
      continue;
    }
    if ((await getProjectBySlug(db, slug)) === undefined) {
      return slug;
    }
  }
  throw new Error("no free slug");
}

function slugOk(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 63;
}

function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
  return slug === "" ? "workspace" : slug;
}

async function readDocument(
  request: FastifyRequest,
): Promise<{ ok: true; value: unknown } | { ok: false; message: string }> {
  const packed = await readPacked(request);
  if (!packed.ok) {
    return packed;
  }
  if (packed.files.size > 0) {
    return { ok: false, message: "OpenAPI import expects a JSON or YAML document" };
  }
  return { ok: true, value: packed.document };
}

async function readPacked(
  request: FastifyRequest,
): Promise<{ ok: true; document: unknown; files: Map<string, Buffer> } | { ok: false; message: string }> {
  try {
    if (request.isMultipart()) {
      const file = await request.file();
      if (file === undefined) {
        return { ok: false, message: "file is required" };
      }
      const bytes = await file.toBuffer();
      if (file.file.truncated) {
        return { ok: false, message: "file is too large" };
      }
      return decodePayload(bytes);
    }
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
      return { ok: false, message: "file is too large" };
    }
    throw error;
  }
  if (Buffer.isBuffer(request.body)) {
    return decodePayload(request.body);
  }
  if (typeof request.body === "string") {
    return decodePayload(Buffer.from(request.body));
  }
  if (typeof request.body === "object" && request.body !== null) {
    return { ok: true, document: request.body, files: new Map() };
  }
  return { ok: false, message: "expected a file or JSON" };
}

function decodePayload(
  bytes: Buffer,
): { ok: true; document: unknown; files: Map<string, Buffer> } | { ok: false; message: string } {
  if (isZip(bytes)) {
    try {
      const entries = unzipStore(bytes, { maxFiles: 64, maxFileBytes: 32 * 1024 * 1024, maxBytes: 64 * 1024 * 1024 });
      const files = new Map(entries.map((entry) => [entry.name, entry.data]));
      const document = files.get("workspace.json");
      if (document === undefined) {
        return { ok: false, message: "zip is missing workspace.json" };
      }
      const parsed = parseText(document.toString("utf8"));
      if (!parsed.ok) {
        return parsed;
      }
      return { ok: true, document: parsed.value, files };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "invalid zip" };
    }
  }
  const parsed = parseText(bytes.toString("utf8"));
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, document: parsed.value, files: new Map() };
}

function parseText(text: string): { ok: true; value: unknown } | { ok: false; message: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return { ok: true, value: JSON.parse(trimmed) as unknown };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "invalid JSON" };
    }
  }
  try {
    return { ok: true, value: parseYaml(trimmed, { maxAliasCount: 0, uniqueKeys: true }) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "invalid YAML" };
  }
}

function readOptionalUuid(value: string | undefined): string | undefined | "invalid" {
  if (value === undefined || value === "") {
    return undefined;
  }
  return parseUuid(value) ?? "invalid";
}

function readAction(value: string | undefined): string | undefined | "invalid" {
  if (value === undefined || value === "") {
    return undefined;
  }
  const action = value.trim();
  if (action.length > 64 || !/^[a-z0-9._]+$/.test(action)) {
    return "invalid";
  }
  return action;
}

function readTime(value: string | undefined): number | undefined | "invalid" {
  if (value === undefined || value === "") {
    return undefined;
  }
  if (!/^\d+$/.test(value)) {
    return "invalid";
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : "invalid";
}

function readLimit(value: string | undefined): number | undefined {
  if (value === undefined || value === "") {
    return 100;
  }
  if (!/^\d+$/.test(value)) {
    return undefined;
  }
  const parsed = Number(value);
  return parsed >= 1 && parsed <= 200 ? parsed : undefined;
}

function jsonOrNull(value: { name: string; op: string; value?: string }[] | undefined): string | null {
  if (value === undefined || value.length === 0) {
    return null;
  }
  return JSON.stringify(value);
}

function mockLabel(value: unknown): string {
  const record = asRecord(value);
  return typeof record?.name === "string" && record.name.trim() !== "" ? record.name : "mock";
}

function profileLabel(value: unknown): string {
  const record = asRecord(value);
  return typeof record?.name === "string" && record.name.trim() !== "" ? record.name : "auth profile";
}

function contentDisposition(filename: string): string {
  return `attachment; filename="${filename}"`;
}

function safeFilename(name: string): string {
  const base = path.basename(name.replaceAll("\\", "/")).replace(/[\r\n\0]/g, "").trim().slice(0, 200);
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

function readJson(text: string | null, fallback: unknown): unknown {
  if (text === null) {
    return fallback;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fallback;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}
