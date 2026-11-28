import { randomUUID, randomBytes } from "node:crypto";
import {
  deleteAuthProfile,
  deleteOauthClient,
  getAuthProfile,
  getDefaultAuthProfile,
  getMock,
  insertAuthProfile,
  insertOauthClient,
  listAuthProfiles,
  listOauthClients,
  updateAuthProfile,
  type AppDatabase,
  type AuthProfilesTable,
  type OauthClientsTable,
} from "@mockrathon/db";
import {
  authProfileCreateSchema,
  authProfilePatchSchema,
  jwtMintSchema,
  oauthClientCreateSchema,
  parseAuthConfig,
} from "@mockrathon/shared";
import type { FastifyInstance } from "fastify";
import { signJwt, unixNow } from "../ingress/jwt.js";
import { sha256Hex } from "../ingress/secrets.js";
import { recordAudit } from "./audit.js";
import { findProject, invalid, missing, readJson } from "./resources.js";

export function registerAuthRoutes(app: FastifyInstance, db: AppDatabase): void {
  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/auth-profiles",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const rows = await listAuthProfiles(db.orm, project.id);
      return rows.map(toProfile);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/auth-profiles",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(authProfileCreateSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      const config = parseAuthConfig(input.data.kind, input.data.config ?? {});
      if (!config.ok) {
        return invalid(reply, config.message);
      }
      const mockId = input.data.mock_id ?? null;
      if (mockId !== null && (await getMock(db.orm, project.id, mockId)) === undefined) {
        return invalid(reply, "mock not found");
      }
      if (mockId === null && (await getDefaultAuthProfile(db.orm, project.id)) !== undefined) {
        return reply.code(409).send({ error: "default_exists" });
      }
      const now = Date.now();
      try {
        const row = await insertAuthProfile(db.orm, {
          id: randomUUID(),
          project_id: project.id,
          mock_id: mockId,
          name: input.data.name,
          kind: input.data.kind,
          config_json: JSON.stringify(config.config),
          created_at: now,
          updated_at: now,
        });
        await recordAudit(db, request, {
          action: "auth_profile.create",
          entityType: "auth_profile",
          entityId: row.id,
          projectId: project.id,
          metadata: { name: row.name, kind: row.kind },
        });
        return reply.code(201).send(toProfile(row));
      } catch (error) {
        if (isUnique(error)) {
          return reply.code(409).send({ error: "default_exists" });
        }
        throw error;
      }
    },
  );

  app.patch<{ Params: { projectId: string; profileId: string } }>(
    "/api/projects/:projectId/auth-profiles/:profileId",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(authProfilePatchSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      if (!hasField(input.data)) {
        return invalid(reply, "no fields");
      }
      const existing = await getAuthProfile(db.orm, project.id, request.params.profileId);
      if (existing === undefined) {
        return missing(reply);
      }
      const kind = input.data.kind ?? existing.kind;
      const raw = input.data.config !== undefined ? input.data.config : readConfig(existing.config_json);
      const config = parseAuthConfig(kind, raw);
      if (!config.ok) {
        return invalid(reply, config.message);
      }
      const updated = await updateAuthProfile(db.orm, project.id, existing.id, {
        name: input.data.name ?? existing.name,
        kind,
        config_json: JSON.stringify(config.config),
        updated_at: Date.now(),
      });
      if (updated === undefined) {
        return missing(reply);
      }
      await recordAudit(db, request, {
        action: "auth_profile.update",
        entityType: "auth_profile",
        entityId: updated.id,
        projectId: project.id,
        metadata: { name: updated.name, kind: updated.kind },
      });
      return toProfile(updated);
    },
  );

  app.delete<{ Params: { projectId: string; profileId: string } }>(
    "/api/projects/:projectId/auth-profiles/:profileId",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      const existing =
        project === undefined
          ? undefined
          : await getAuthProfile(db.orm, project.id, request.params.profileId);
      if (
        project === undefined ||
        existing === undefined ||
        !(await deleteAuthProfile(db.orm, project.id, existing.id))
      ) {
        return missing(reply);
      }
      await recordAudit(db, request, {
        action: "auth_profile.delete",
        entityType: "auth_profile",
        entityId: existing.id,
        projectId: project.id,
        metadata: { name: existing.name, kind: existing.kind },
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { projectId: string; profileId: string } }>(
    "/api/projects/:projectId/auth-profiles/:profileId/mint",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(jwtMintSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      const profile = await getAuthProfile(db.orm, project.id, request.params.profileId);
      if (profile === undefined) {
        return missing(reply);
      }
      const config = parseAuthConfig(profile.kind, readConfig(profile.config_json));
      if (!config.ok || config.kind !== "jwt") {
        return invalid(reply, "mint is only for jwt profiles");
      }
      const ttl = input.data.ttl_sec ?? config.config.ttl_sec;
      const iat = unixNow();
      const exp = iat + ttl;
      const token = signJwt(config.config.secret, {
        iss: config.config.iss,
        aud: config.config.aud,
        sub: input.data.sub ?? "test",
        iat,
        exp,
      });
      return { token, expires_at: exp * 1000 };
    },
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/oauth-clients",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const rows = await listOauthClients(db.orm, project.id);
      return rows.map(toClient);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/oauth-clients",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(oauthClientCreateSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }
      const secret = randomBytes(32).toString("base64url");
      const now = Date.now();
      try {
        const row = await insertOauthClient(db.orm, {
          id: randomUUID(),
          project_id: project.id,
          client_id: input.data.client_id,
          client_secret_hash: sha256Hex(secret),
          redirect_uris_json: JSON.stringify(input.data.redirect_uris),
          created_at: now,
        });
        await recordAudit(db, request, {
          action: "oauth_client.create",
          entityType: "oauth_client",
          entityId: row.id,
          projectId: project.id,
          metadata: { client_id: row.client_id },
        });
        return reply.code(201).send({ ...toClient(row), client_secret: secret });
      } catch (error) {
        if (isUnique(error)) {
          return reply.code(409).send({ error: "client_id_taken" });
        }
        throw error;
      }
    },
  );

  app.delete<{ Params: { projectId: string; clientId: string } }>(
    "/api/projects/:projectId/oauth-clients/:clientId",
    async (request, reply) => {
      const project = await findProject(db, request.params.projectId);
      const existing =
        project === undefined
          ? undefined
          : (await listOauthClients(db.orm, project.id)).find((client) => client.id === request.params.clientId);
      if (
        project === undefined ||
        existing === undefined ||
        !(await deleteOauthClient(db.orm, project.id, existing.id))
      ) {
        return missing(reply);
      }
      await recordAudit(db, request, {
        action: "oauth_client.delete",
        entityType: "oauth_client",
        entityId: existing.id,
        projectId: project.id,
        metadata: { client_id: existing.client_id },
      });
      return reply.code(204).send();
    },
  );
}

function toProfile(row: AuthProfilesTable) {
  return {
    id: row.id,
    project_id: row.project_id,
    mock_id: row.mock_id,
    name: row.name,
    kind: row.kind,
    config: readConfig(row.config_json),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toClient(row: OauthClientsTable) {
  return {
    id: row.id,
    project_id: row.project_id,
    client_id: row.client_id,
    redirect_uris: readConfig(row.redirect_uris_json),
    created_at: row.created_at,
  };
}

function readConfig(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function hasField(value: object): boolean {
  return Object.values(value).some((item) => item !== undefined);
}

function isUnique(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    if ("code" in current) {
      const code = (current as { code: unknown }).code;
      if (
        code === "SQLITE_CONSTRAINT_UNIQUE" ||
        code === "SQLITE_CONSTRAINT" ||
        code === "23505"
      ) {
        return true;
      }
    }
    current = "cause" in current ? (current as { cause: unknown }).cause : undefined;
  }
  return false;
}
