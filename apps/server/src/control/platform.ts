import { randomUUID } from "node:crypto";
import {
  countActiveSystemAdmins,
  countUsers,
  deleteMember,
  deleteSession,
  deleteSessionsForUser,
  getMember,
  getProjectBySlug,
  getSessionByHash,
  getUser,
  getUserByEmail,
  insertApiKey,
  insertMember,
  insertProject,
  insertSession,
  insertUser,
  listApiKeys,
  listMembers,
  listMembershipsForUser,
  listUsers,
  revokeApiKey,
  updateMemberRole,
  updateUser,
  type AppDatabase,
  type PlatformApiKeysTable,
  type UsersTable,
} from "@mockrathon/db";
import { parseUuid } from "@mockrathon/shared";
import type { FastifyInstance } from "fastify";
import { actorOf, forbid, isRole, roleOn, type Role } from "./access.js";
import { recordAudit } from "./audit.js";
import {
  clearSessionCookie,
  hashPassword,
  isLoopback,
  MIN_PASSWORD_LENGTH,
  newSecret,
  newSessionToken,
  normalizeEmail,
  normalizeName,
  readSessionCookie,
  sha256,
  slugifyName,
  verifyPassword,
  writeSessionCookie,
} from "./identity.js";
import { isInstallKey, loadInstallSettings, saveInstallSettings, type InstallSettings } from "./install-settings.js";
import { invalid, missing } from "./resources.js";

export function registerPlatformRoutes(app: FastifyInstance, db: AppDatabase): void {
  app.post("/api/setup", async (request, reply) => {
    if (!isLoopback(request)) {
      return reply.code(403).send({ error: "setup_loopback_only" });
    }
    if ((await countUsers(db.orm)) > 0) {
      return reply.code(409).send({ error: "setup_closed" });
    }
    const body = readSetup(request.body);
    if (!body.ok) {
      return invalid(reply, body.message);
    }
    const now = Date.now();
    const userId = randomUUID();
    const passwordHash = await hashPassword(body.password);
    let workspace: { name: string; slug: string } | undefined;
    if (body.workspaceName !== undefined) {
      const name = normalizeName(body.workspaceName);
      const slug = name === undefined ? "" : slugifyName(name);
      if (name === undefined || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        return invalid(reply, "workspace name needs a letter or number");
      }
      workspace = { name, slug };
    }
    const user: UsersTable = {
      id: userId,
      email: body.email,
      display_name: body.displayName,
      password_hash: passwordHash,
      is_system_admin: 1,
      disabled_at: null,
      created_at: now,
      updated_at: now,
    };
    let project: { id: string; name: string; slug: string } | null = null;
    try {
      await db.orm.transaction().execute(async (trx) => {
        await insertUser(trx, user);
        if (workspace === undefined) {
          return;
        }
        if (await getProjectBySlug(trx, workspace.slug)) {
          throw new Error("slug_taken");
        }
        const projectId = randomUUID();
        await insertProject(trx, {
          id: projectId,
          name: workspace.name,
          slug: workspace.slug,
          description: null,
          settings_json: "{}",
          created_at: now,
          updated_at: now,
        });
        await insertMember(trx, {
          project_id: projectId,
          user_id: userId,
          role: "owner",
          created_at: now,
        });
        project = { id: projectId, name: workspace.name, slug: workspace.slug };
      });
    } catch (error) {
      if (error instanceof Error && error.message === "slug_taken") {
        return reply.code(409).send({ error: "slug_taken" });
      }
      throw error;
    }
    await startSession(db, reply, userId);
    return reply.code(201).send({ user: toUser(user), project });
  });

  app.post("/api/session", async (request, reply) => {
    const body = readLogin(request.body);
    if (!body.ok) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    const user = await getUserByEmail(db.orm, body.email);
    if (
      user === undefined ||
      user.disabled_at !== null ||
      !(await verifyPassword(body.password, user.password_hash))
    ) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    await startSession(db, reply, user.id);
    return { user: toUser(user) };
  });

  app.delete("/api/session", async (request, reply) => {
    const token = readSessionCookie(request);
    if (token !== undefined && token !== "") {
      const session = await getSessionByHash(db.orm, sha256(token));
      if (session !== undefined) {
        await deleteSession(db.orm, session.id);
      }
    }
    clearSessionCookie(reply);
    return reply.code(204).send();
  });

  app.get("/api/me", async (request, reply) => {
    const actor = actorOf(request);
    if (actor === undefined) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    return {
      ...toUser(actor.user),
      memberships: actor.memberships.map((item) => ({ project_id: item.projectId, role: item.role })),
    };
  });

  app.get("/api/users", async () => {
    const users = await listUsers(db.orm);
    const memberships = await Promise.all(users.map((user) => listMembershipsForUser(db.orm, user.id)));
    return users.map((user, index) => ({
      ...toUser(user),
      memberships: (memberships[index] ?? []).map((item) => ({
        project_id: item.project_id,
        role: item.role,
      })),
    }));
  });

  app.post("/api/users", async (request, reply) => {
    const body = readNewUser(request.body);
    if (!body.ok) {
      return invalid(reply, body.message);
    }
    if (await getUserByEmail(db.orm, body.email)) {
      return reply.code(409).send({ error: "email_taken" });
    }
    const now = Date.now();
    const user = await insertUser(db.orm, {
      id: randomUUID(),
      email: body.email,
      display_name: body.displayName,
      password_hash: await hashPassword(body.password),
      is_system_admin: body.systemAdmin ? 1 : 0,
      disabled_at: null,
      created_at: now,
      updated_at: now,
    });
    await recordAudit(db, request, {
      action: "user.create",
      entityType: "user",
      entityId: user.id,
      metadata: { email: user.email, display_name: user.display_name },
    });
    return reply.code(201).send(toUser(user));
  });

  app.patch<{ Params: { userId: string } }>("/api/users/:userId", async (request, reply) => {
    const id = parseUuid(request.params.userId);
    const actor = actorOf(request);
    if (id === undefined || actor === undefined) {
      return missing(reply);
    }
    const target = await getUser(db.orm, id);
    if (target === undefined) {
      return missing(reply);
    }
    const body = readUserPatch(request.body);
    if (!body.ok) {
      return invalid(reply, body.message);
    }
    const patch: Partial<Omit<UsersTable, "id" | "created_at">> = { updated_at: Date.now() };
    if (body.displayName !== undefined) {
      patch.display_name = body.displayName;
    }
    if (body.password !== undefined) {
      patch.password_hash = await hashPassword(body.password);
    }
    if (body.systemAdmin !== undefined && body.systemAdmin !== (target.is_system_admin === 1)) {
      if (!body.systemAdmin && target.is_system_admin === 1 && (await countActiveSystemAdmins(db.orm)) <= 1) {
        return invalid(reply, "the install needs a system admin");
      }
      patch.is_system_admin = body.systemAdmin ? 1 : 0;
    }
    if (body.disabled !== undefined) {
      const disabling = body.disabled && target.disabled_at === null;
      const enabling = !body.disabled && target.disabled_at !== null;
      if (disabling && target.is_system_admin === 1 && (await countActiveSystemAdmins(db.orm)) <= 1) {
        return invalid(reply, "the install needs a system admin");
      }
      if (disabling) {
        patch.disabled_at = Date.now();
        await deleteSessionsForUser(db.orm, target.id);
      } else if (enabling) {
        patch.disabled_at = null;
      }
    }
    const updated = await updateUser(db.orm, target.id, patch);
    const metadata: Record<string, unknown> = {};
    if (body.displayName !== undefined) {
      metadata.display_name = body.displayName;
    }
    if (body.password !== undefined) {
      metadata.password_changed = true;
    }
    if (body.disabled !== undefined) {
      metadata.disabled = body.disabled;
    }
    if (body.systemAdmin !== undefined) {
      metadata.is_system_admin = body.systemAdmin;
    }
    await recordAudit(db, request, {
      action: "user.update",
      entityType: "user",
      entityId: target.id,
      metadata,
    });
    return toUser(updated ?? target);
  });

  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/members",
    async (request) => {
      const projectId = parseUuid(request.params.projectId);
      if (projectId === undefined) {
        return [];
      }
      const members = await listMembers(db.orm, projectId);
      const users = await Promise.all(members.map((member) => getUser(db.orm, member.user_id)));
      return members.map((member, index) => {
        const user = users[index];
        return {
          user_id: member.user_id,
          email: user?.email ?? "",
          display_name: user?.display_name ?? "",
          role: member.role,
          disabled: user?.disabled_at !== null && user !== undefined,
          created_at: member.created_at,
        };
      });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/members",
    async (request, reply) => {
      const actor = actorOf(request);
      const projectId = parseUuid(request.params.projectId);
      if (actor === undefined || projectId === undefined) {
        return missing(reply);
      }
      const body = readMember(request.body);
      if (!body.ok) {
        return invalid(reply, body.message);
      }
      const actorRole = roleOn(actor, projectId);
      if (actorRole === undefined) {
        return forbid(reply);
      }
      const blocked = memberChangeBlocked(actorRole, undefined, body.role);
      if (blocked !== undefined) {
        return forbid(reply, blocked);
      }
      const user = await getUserByEmail(db.orm, body.email);
      if (user === undefined) {
        return missing(reply);
      }
      if (await getMember(db.orm, projectId, user.id)) {
        return reply.code(409).send({ error: "already_member" });
      }
      const row = await insertMember(db.orm, {
        project_id: projectId,
        user_id: user.id,
        role: body.role,
        created_at: Date.now(),
      });
      await recordAudit(db, request, {
        action: "member.create",
        entityType: "member",
        entityId: user.id,
        projectId,
        metadata: { email: user.email, role: row.role },
      });
      return reply.code(201).send({ user_id: user.id, email: user.email, role: row.role });
    },
  );

  app.patch<{ Params: { projectId: string; userId: string } }>(
    "/api/projects/:projectId/members/:userId",
    async (request, reply) => {
      const actor = actorOf(request);
      const projectId = parseUuid(request.params.projectId);
      const userId = parseUuid(request.params.userId);
      if (actor === undefined || projectId === undefined || userId === undefined) {
        return missing(reply);
      }
      const body = readRole(request.body);
      if (!body.ok) {
        return invalid(reply, body.message);
      }
      const actorRole = roleOn(actor, projectId);
      const current = await getMember(db.orm, projectId, userId);
      if (actorRole === undefined || current === undefined || !isRole(current.role)) {
        return missing(reply);
      }
      const blocked = memberChangeBlocked(actorRole, current.role, body.role);
      if (blocked !== undefined) {
        return forbid(reply, blocked);
      }
      if (current.role === "owner" && body.role !== "owner" && (await ownerCount(db, projectId)) <= 1) {
        return invalid(reply, "this project needs an owner");
      }
      await updateMemberRole(db.orm, projectId, userId, body.role);
      await recordAudit(db, request, {
        action: "member.update",
        entityType: "member",
        entityId: userId,
        projectId,
        metadata: { role: body.role },
      });
      return { user_id: userId, role: body.role };
    },
  );

  app.delete<{ Params: { projectId: string; userId: string } }>(
    "/api/projects/:projectId/members/:userId",
    async (request, reply) => {
      const actor = actorOf(request);
      const projectId = parseUuid(request.params.projectId);
      const userId = parseUuid(request.params.userId);
      if (actor === undefined || projectId === undefined || userId === undefined) {
        return missing(reply);
      }
      const actorRole = roleOn(actor, projectId);
      const current = await getMember(db.orm, projectId, userId);
      if (actorRole === undefined || current === undefined || !isRole(current.role)) {
        return missing(reply);
      }
      if (actorRole === "admin" && current.role === "owner") {
        return forbid(reply, "admins cannot change the owner");
      }
      if (current.role === "owner" && (await ownerCount(db, projectId)) <= 1) {
        return invalid(reply, "this project needs an owner");
      }
      await deleteMember(db.orm, projectId, userId);
      await recordAudit(db, request, {
        action: "member.delete",
        entityType: "member",
        entityId: userId,
        projectId,
        metadata: { role: current.role },
      });
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/api-keys",
    async (request) => {
      const projectId = parseUuid(request.params.projectId);
      if (projectId === undefined) {
        return [];
      }
      const members = new Set((await listMembers(db.orm, projectId)).map((member) => member.user_id));
      const keys = await listApiKeys(db.orm);
      return keys
        .filter((key) => key.project_id === projectId || (key.project_id === null && members.has(key.user_id)))
        .map(toApiKey);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/api-keys",
    async (request, reply) => {
      const actor = actorOf(request);
      const projectId = parseUuid(request.params.projectId);
      if (actor === undefined || projectId === undefined) {
        return missing(reply);
      }
      const body = readKey(request.body);
      if (!body.ok) {
        return invalid(reply, body.message);
      }
      const minted = newSecret("mr_");
      const now = Date.now();
      const row = await insertApiKey(db.orm, {
        id: randomUUID(),
        user_id: actor.user.id,
        project_id: body.allProjects ? null : projectId,
        name: body.name,
        key_prefix: minted.display,
        key_hash: minted.hash,
        created_at: now,
        last_used_at: null,
        revoked_at: null,
      });
      await recordAudit(db, request, {
        action: "api_key.create",
        entityType: "api_key",
        entityId: row.id,
        projectId,
        metadata: { name: row.name, key_prefix: row.key_prefix, scope: body.allProjects ? "all" : "project" },
      });
      return reply.code(201).send({ ...toApiKey(row), key: minted.secret });
    },
  );

  app.delete<{ Params: { projectId: string; keyId: string } }>(
    "/api/projects/:projectId/api-keys/:keyId",
    async (request, reply) => {
      const projectId = parseUuid(request.params.projectId);
      const keyId = parseUuid(request.params.keyId);
      if (projectId === undefined || keyId === undefined) {
        return missing(reply);
      }
      const keys = await listApiKeys(db.orm);
      const key = keys.find((item) => item.id === keyId);
      if (key === undefined) {
        return missing(reply);
      }
      const members = new Set((await listMembers(db.orm, projectId)).map((member) => member.user_id));
      const inScope = key.project_id === projectId || (key.project_id === null && members.has(key.user_id));
      if (!inScope) {
        return missing(reply);
      }
      await revokeApiKey(db.orm, key.id, Date.now());
      await recordAudit(db, request, {
        action: "api_key.revoke",
        entityType: "api_key",
        entityId: key.id,
        projectId,
        metadata: { name: key.name, key_prefix: key.key_prefix },
      });
      return reply.code(204).send();
    },
  );

  app.get("/api/settings", async () => loadInstallSettings(db));

  app.patch("/api/settings", async (request, reply) => {
    const body = readSettings(request.body);
    if (!body.ok) {
      return invalid(reply, body.message);
    }
    const saved = await saveInstallSettings(db, body.data);
    if (!saved.ok) {
      return invalid(reply, saved.message);
    }
    await recordAudit(db, request, {
      action: "settings.update",
      entityType: "settings",
      metadata: { fields: Object.keys(body.data) },
    });
    return saved.settings;
  });
}

export async function bootstrapAdmin(db: AppDatabase): Promise<void> {
  const email = normalizeEmail(process.env.MOCKRATHON_BOOTSTRAP_EMAIL ?? "");
  const password = process.env.MOCKRATHON_BOOTSTRAP_PASSWORD ?? "";
  if (email === undefined || password === "") {
    return;
  }
  if ((await countUsers(db.orm)) > 0) {
    return;
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error("MOCKRATHON_BOOTSTRAP_PASSWORD must be at least 12 characters");
    return;
  }
  const now = Date.now();
  await insertUser(db.orm, {
    id: randomUUID(),
    email,
    display_name: email.split("@")[0] || email,
    password_hash: await hashPassword(password),
    is_system_admin: 1,
    disabled_at: null,
    created_at: now,
    updated_at: now,
  });
}

async function startSession(db: AppDatabase, reply: Parameters<typeof writeSessionCookie>[0], userId: string) {
  const session = newSessionToken();
  await insertSession(db.orm, {
    id: randomUUID(),
    user_id: userId,
    token_hash: session.hash,
    expires_at: session.expiresAt,
    created_at: Date.now(),
  });
  writeSessionCookie(reply, session.token);
}

async function ownerCount(db: AppDatabase, projectId: string): Promise<number> {
  const members = await listMembers(db.orm, projectId);
  return members.filter((member) => member.role === "owner").length;
}

function memberChangeBlocked(actorRole: Role, targetRole: Role | undefined, nextRole: Role): string | undefined {
  if (actorRole === "admin" && (targetRole === "owner" || nextRole === "owner")) {
    return "admins cannot change the owner";
  }
  if (actorRole !== "admin" && actorRole !== "owner") {
    return "forbidden";
  }
  return undefined;
}

function toUser(user: UsersTable) {
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    is_system_admin: user.is_system_admin === 1,
    disabled: user.disabled_at !== null,
    created_at: user.created_at,
  };
}

function toApiKey(key: PlatformApiKeysTable) {
  return {
    id: key.id,
    user_id: key.user_id,
    project_id: key.project_id,
    name: key.name,
    key_prefix: key.key_prefix,
    created_at: key.created_at,
    last_used_at: key.last_used_at,
    revoked_at: key.revoked_at,
  };
}

function readSetup(body: unknown):
  | { ok: true; email: string; displayName: string; password: string; workspaceName?: string }
  | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined) {
    return { ok: false, message: "expected an object" };
  }
  const email = typeof record.email === "string" ? normalizeEmail(record.email) : undefined;
  const displayName = typeof record.display_name === "string" ? normalizeName(record.display_name) : undefined;
  const password = typeof record.password === "string" ? record.password : "";
  if (email === undefined) {
    return { ok: false, message: "email is invalid" };
  }
  if (displayName === undefined) {
    return { ok: false, message: "name is required" };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, message: "password must be at least 12 characters" };
  }
  const workspace = record.workspace_name;
  if (workspace === undefined || workspace === null || workspace === "") {
    return { ok: true, email, displayName, password };
  }
  if (typeof workspace !== "string") {
    return { ok: false, message: "workspace name is invalid" };
  }
  return { ok: true, email, displayName, password, workspaceName: workspace };
}

function readLogin(body: unknown): { ok: true; email: string; password: string } | { ok: false } {
  const record = asRecord(body);
  if (record === undefined || typeof record.email !== "string" || typeof record.password !== "string") {
    return { ok: false };
  }
  const email = normalizeEmail(record.email);
  if (email === undefined || record.password === "") {
    return { ok: false };
  }
  return { ok: true, email, password: record.password };
}

function readNewUser(body: unknown):
  | { ok: true; email: string; displayName: string; password: string; systemAdmin: boolean }
  | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined) {
    return { ok: false, message: "expected an object" };
  }
  const email = typeof record.email === "string" ? normalizeEmail(record.email) : undefined;
  const displayName = typeof record.display_name === "string" ? normalizeName(record.display_name) : undefined;
  const password = typeof record.password === "string" ? record.password : "";
  if (email === undefined) {
    return { ok: false, message: "email is invalid" };
  }
  if (displayName === undefined) {
    return { ok: false, message: "name is required" };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, message: "password must be at least 12 characters" };
  }
  return {
    ok: true,
    email,
    displayName,
    password,
    systemAdmin: record.is_system_admin === true,
  };
}

function readUserPatch(body: unknown):
  | { ok: true; displayName?: string; password?: string; systemAdmin?: boolean; disabled?: boolean }
  | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined) {
    return { ok: false, message: "expected an object" };
  }
  const patch: { ok: true; displayName?: string; password?: string; systemAdmin?: boolean; disabled?: boolean } = { ok: true };
  if (record.display_name !== undefined) {
    if (typeof record.display_name !== "string") {
      return { ok: false, message: "name is invalid" };
    }
    const name = normalizeName(record.display_name);
    if (name === undefined) {
      return { ok: false, message: "name is required" };
    }
    patch.displayName = name;
  }
  if (record.password !== undefined) {
    if (typeof record.password !== "string" || record.password.length < MIN_PASSWORD_LENGTH) {
      return { ok: false, message: "password must be at least 12 characters" };
    }
    patch.password = record.password;
  }
  if (record.is_system_admin !== undefined) {
    if (typeof record.is_system_admin !== "boolean") {
      return { ok: false, message: "is_system_admin must be boolean" };
    }
    patch.systemAdmin = record.is_system_admin;
  }
  if (record.disabled !== undefined) {
    if (typeof record.disabled !== "boolean") {
      return { ok: false, message: "disabled must be boolean" };
    }
    patch.disabled = record.disabled;
  }
  if (
    patch.displayName === undefined &&
    patch.password === undefined &&
    patch.systemAdmin === undefined &&
    patch.disabled === undefined
  ) {
    return { ok: false, message: "no fields" };
  }
  return patch;
}

function readMember(body: unknown): { ok: true; email: string; role: Role } | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined || typeof record.email !== "string" || typeof record.role !== "string") {
    return { ok: false, message: "email and role are required" };
  }
  const email = normalizeEmail(record.email);
  if (email === undefined) {
    return { ok: false, message: "email is invalid" };
  }
  if (!isRole(record.role)) {
    return { ok: false, message: "role must be owner, admin, editor, or viewer" };
  }
  return { ok: true, email, role: record.role };
}

function readRole(body: unknown): { ok: true; role: Role } | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined || typeof record.role !== "string" || !isRole(record.role)) {
    return { ok: false, message: "role must be owner, admin, editor, or viewer" };
  }
  return { ok: true, role: record.role };
}

function readKey(body: unknown): { ok: true; name: string; allProjects: boolean } | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined || typeof record.name !== "string") {
    return { ok: false, message: "name is required" };
  }
  const name = record.name.trim();
  if (name.length < 1 || name.length > 80) {
    return { ok: false, message: "name is required" };
  }
  return { ok: true, name, allProjects: record.scope === "all" };
}

function readSettings(body: unknown): { ok: true; data: Partial<InstallSettings> } | { ok: false; message: string } {
  const record = asRecord(body);
  if (record === undefined) {
    return { ok: false, message: "expected an object" };
  }
  const data: Partial<InstallSettings> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!isInstallKey(key)) {
      return { ok: false, message: `${key} is not a setting` };
    }
    if (typeof value !== "number" || !Number.isInteger(value)) {
      return { ok: false, message: `${key} must be an integer` };
    }
    data[key] = value;
  }
  if (Object.keys(data).length === 0) {
    return { ok: false, message: "no fields" };
  }
  return { ok: true, data };
}

function asRecord(body: unknown): Record<string, unknown> | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return undefined;
  }
  return body as Record<string, unknown>;
}
