import {
  countUsers,
  getApiKeyByHash,
  getProject,
  getSessionByHash,
  getUser,
  listMembershipsForUser,
  touchApiKey,
  type AppDatabase,
  type UsersTable,
} from "@mockrathon/db";
import { parseUuid } from "@mockrathon/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { readSessionCookie, sha256 } from "./identity.js";

export const ROLES = ["owner", "admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

type Action = "read" | "write" | "settings" | "keys" | "members" | "members_read" | "export" | "delete";

export type Actor = {
  user: UsersTable;
  memberships: { projectId: string; role: Role }[];
  sessionId?: string;
  apiKey?: { id: string; projectId: string | null };
};

const actors = new WeakMap<FastifyRequest, Actor>();

export function actorOf(request: FastifyRequest): Actor | undefined {
  return actors.get(request);
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function registerGuard(app: FastifyInstance, db: AppDatabase): void {
  app.addHook("preHandler", async (request, reply) => {
    const path = request.url.split("?")[0] ?? "/";
    // Static `/*` and the not-found handler have no API route. Leave those as 404.
    const routeUrl = request.routeOptions.url;
    if (routeUrl === undefined || routeUrl === "/*") {
      return;
    }
    if (!path.startsWith("/api") && !path.startsWith("/ws/")) {
      return;
    }
    if (isPublic(request.method, path)) {
      return;
    }
    const actor = await authenticate(db, request);
    if (actor === undefined) {
      const setupRequired = path === "/api/me" && (await countUsers(db.orm)) === 0;
      return reply.code(401).send(
        setupRequired
          ? { error: "unauthorized", setup_required: true }
          : { error: "unauthorized" },
      );
    }
    actors.set(request, actor);
    if (needsSystemAdmin(path)) {
      if (actor.apiKey !== undefined || actor.user.is_system_admin !== 1) {
        return reply.code(403).send({ error: "forbidden" });
      }
      return;
    }
    const project = path.match(/^\/(?:api|ws)\/projects\/([^/]+)(?:\/(.*))?$/);
    if (project === null) {
      return;
    }
    const projectId = project[1] ?? "";
    const rest = project[2] ?? "";
    if (projectId === "import" && rest === "") {
      return;
    }
    const decision = await allowProject(db, actor, projectId, actionFor(request.method, rest));
    if (decision === "missing") {
      return reply.code(404).send({ error: "not_found" });
    }
    if (decision === "deny") {
      return reply.code(403).send({ error: "forbidden" });
    }
  });
}

export function canReadProject(actor: Actor, projectId: string): boolean {
  return can(actor, projectId, "read");
}

async function authenticate(db: AppDatabase, request: FastifyRequest): Promise<Actor | undefined> {
  const header = request.headers.authorization;
  if (typeof header === "string" && header.toLowerCase().startsWith("bearer ")) {
    return authenticateKey(db, header.slice(7).trim());
  }
  const token = readSessionCookie(request);
  if (token === undefined || token === "") {
    return undefined;
  }
  const session = await getSessionByHash(db.orm, sha256(token));
  if (session === undefined || session.expires_at <= Date.now()) {
    return undefined;
  }
  const user = await getUser(db.orm, session.user_id);
  if (user === undefined || user.disabled_at !== null) {
    return undefined;
  }
  return {
    user,
    memberships: await membershipsOf(db, user.id),
    sessionId: session.id,
  };
}

async function authenticateKey(db: AppDatabase, secret: string): Promise<Actor | undefined> {
  if (secret === "") {
    return undefined;
  }
  const key = await getApiKeyByHash(db.orm, sha256(secret));
  if (key === undefined || key.revoked_at !== null) {
    return undefined;
  }
  const user = await getUser(db.orm, key.user_id);
  if (user === undefined || user.disabled_at !== null) {
    return undefined;
  }
  await touchApiKey(db.orm, key.id, Date.now());
  return {
    user,
    memberships: await membershipsOf(db, user.id),
    apiKey: { id: key.id, projectId: key.project_id },
  };
}

async function membershipsOf(
  db: AppDatabase,
  userId: string,
): Promise<{ projectId: string; role: Role }[]> {
  const rows = await listMembershipsForUser(db.orm, userId);
  return rows.flatMap((row) =>
    isRole(row.role) ? [{ projectId: row.project_id, role: row.role }] : [],
  );
}

async function allowProject(
  db: AppDatabase,
  actor: Actor,
  projectId: string,
  action: Action,
): Promise<"ok" | "missing" | "deny"> {
  const id = parseUuid(projectId);
  if (id === undefined || (await getProject(db.orm, id)) === undefined) {
    return "missing";
  }
  return can(actor, id, action) ? "ok" : "deny";
}

function can(actor: Actor, projectId: string, action: Action): boolean {
  if (actor.apiKey?.projectId !== undefined && actor.apiKey.projectId !== null && actor.apiKey.projectId !== projectId) {
    return false;
  }
  const role = actor.memberships.find((item) => item.projectId === projectId)?.role;
  if (actor.apiKey !== undefined && role === undefined) {
    return false;
  }
  if (
    actor.apiKey === undefined &&
    actor.user.is_system_admin === 1 &&
    (action === "read" || action === "members_read" || action === "export" || action === "delete")
  ) {
    return true;
  }
  if (role === undefined) {
    return false;
  }
  if (action === "read") {
    return true;
  }
  if (action === "write") {
    return role === "editor" || role === "admin" || role === "owner";
  }
  if (action === "settings" || action === "keys" || action === "members" || action === "members_read" || action === "export") {
    return role === "admin" || role === "owner";
  }
  return role === "owner";
}

function actionFor(method: string, rest: string): Action {
  if (rest === "test-request") {
    return "read";
  }
  if (rest === "members" && (method === "GET" || method === "HEAD")) {
    return "members_read";
  }
  if (rest === "members" || rest.startsWith("members/")) {
    return "members";
  }
  if (rest === "api-keys" || rest.startsWith("api-keys/")) {
    return "keys";
  }
  if (rest === "export" && (method === "GET" || method === "HEAD")) {
    return "export";
  }
  if (rest === "export" || rest === "import/openapi") {
    return "settings";
  }
  if (rest === "" && method === "PATCH") {
    return "settings";
  }
  if (rest === "" && method === "DELETE") {
    return "delete";
  }
  if (method === "GET" || method === "HEAD") {
    return "read";
  }
  return "write";
}

function isPublic(method: string, path: string): boolean {
  if (method === "POST" && (path === "/api/setup" || path === "/api/session")) {
    return true;
  }
  if (method === "DELETE" && path === "/api/session") {
    return true;
  }
  return method === "GET" && path === "/api/runtime";
}

function needsSystemAdmin(path: string): boolean {
  return path === "/api/users" || path.startsWith("/api/users/") || path === "/api/settings";
}

export function roleOn(actor: Actor, projectId: string): Role | undefined {
  return actor.memberships.find((item) => item.projectId === projectId)?.role;
}

export function visibleProjectIds(actor: Actor): "all" | Set<string> {
  if (actor.apiKey !== undefined) {
    if (actor.apiKey.projectId !== null) {
      return new Set(actor.memberships.some((item) => item.projectId === actor.apiKey?.projectId) ? [actor.apiKey.projectId] : []);
    }
    return new Set(actor.memberships.map((item) => item.projectId));
  }
  if (actor.user.is_system_admin === 1) {
    return "all";
  }
  return new Set(actor.memberships.map((item) => item.projectId));
}

export function forbid(reply: FastifyReply, message?: string) {
  return reply.code(403).send(message === undefined ? { error: "forbidden" } : { error: "forbidden", message });
}
