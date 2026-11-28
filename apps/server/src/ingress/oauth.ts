import { createHash, randomBytes } from "node:crypto";
import {
  getDefaultAuthProfile,
  getOauthClientByClientId,
  getProjectBySlug,
  insertOauthCode,
  takeOauthCode,
  type AppDatabase,
} from "@mockrathon/db";
import { parseAuthConfig, type Oauth2Config } from "@mockrathon/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import { signJwt, unixNow } from "./jwt.js";
import { headerValue } from "./auth.js";
import { openRequestLog, type LoggedBody } from "./log.js";
import { safeEqual, sha256Hex } from "./secrets.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const PKCE = /^[A-Za-z0-9-._~]{43,128}$/;

// The project token endpoint signs with the default profile. A per-mock oauth2 profile checks its own secret.
export async function handleOauth(
  db: AppDatabase,
  request: FastifyRequest,
  reply: FastifyReply,
  slug: string,
  path: string,
  captured: LoggedBody | undefined,
  clock: { started: number; receivedAt: number },
): Promise<unknown> {
  const project = await getProjectBySlug(db.orm, slug);
  if (project === undefined) {
    return reply.code(404).send({ error: "not_found" });
  }
  const draft = openRequestLog(request, {
    ...clock,
    projectId: project.id,
    path,
    captured,
  });
  draft.authResult = "oauth";
  const profile = await oauthProfile(db, project.id);
  if (profile === undefined) {
    return reply.code(404).send({ error: "oauth_not_configured" });
  }
  if (path === "/.mockrathon/oauth/authorize") {
    if (request.method !== "GET") {
      return reply.code(405).header("Allow", "GET").send({ error: "method_not_allowed" });
    }
    return authorize(db, reply, project.id, profile, request.query);
  }
  if (request.method !== "POST") {
    return reply.code(405).header("Allow", "POST").send({ error: "method_not_allowed" });
  }
  return token(db, request, reply, project.id, profile, captured?.bytes);
}

async function oauthProfile(db: AppDatabase, projectId: string): Promise<Oauth2Config | undefined> {
  const row = await getDefaultAuthProfile(db.orm, projectId);
  if (row === undefined || row.kind !== "oauth2") {
    return undefined;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(row.config_json) as unknown;
  } catch {
    return undefined;
  }
  const parsed = parseAuthConfig("oauth2", raw);
  return parsed.ok && parsed.kind === "oauth2" ? parsed.config : undefined;
}

async function authorize(
  db: AppDatabase,
  reply: FastifyReply,
  projectId: string,
  profile: Oauth2Config,
  query: unknown,
): Promise<unknown> {
  const responseType = queryString(query, "response_type");
  const clientId = queryString(query, "client_id");
  const redirectUri = queryString(query, "redirect_uri");
  const scope = queryString(query, "scope");
  const state = queryString(query, "state");
  const challenge = queryString(query, "code_challenge");
  const method = queryString(query, "code_challenge_method");
  if (
    responseType === null ||
    clientId === null ||
    redirectUri === null ||
    scope === null ||
    state === null ||
    challenge === null ||
    method === null
  ) {
    return oauthError(reply, 400, "invalid_request", "query parameters must be strings");
  }
  if (clientId === undefined || redirectUri === undefined) {
    return oauthError(reply, 400, "invalid_request", "client_id and redirect_uri are required");
  }
  if (state !== undefined && state.length > 512) {
    return oauthError(reply, 400, "invalid_request", "state is too long");
  }
  const client = await getOauthClientByClientId(db.orm, projectId, clientId);
  const redirects = client === undefined ? [] : readUris(client.redirect_uris_json);
  if (client === undefined || !redirects.includes(redirectUri)) {
    return oauthError(reply, 400, "invalid_request", "unknown client or redirect_uri");
  }
  if (responseType !== "code") {
    return redirectError(reply, redirectUri, "unsupported_response_type", state);
  }
  if ((challenge === undefined) !== (method === undefined)) {
    return redirectError(reply, redirectUri, "invalid_request", state);
  }
  if (method !== undefined && (method !== "S256" || !PKCE.test(challenge ?? ""))) {
    return redirectError(reply, redirectUri, "invalid_request", state);
  }
  const granted = grantScopes(scope, profile.scopes);
  if (granted === undefined) {
    return redirectError(reply, redirectUri, "invalid_scope", state);
  }
  if (!profile.auto_approve) {
    return redirectError(reply, redirectUri, "access_denied", state);
  }
  const code = randomBytes(32).toString("base64url");
  await insertOauthCode(db.orm, {
    code_hash: sha256Hex(code),
    project_id: projectId,
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: granted,
    code_challenge: challenge ?? null,
    code_challenge_method: method ?? null,
    expires_at: Date.now() + CODE_TTL_MS,
    consumed_at: null,
  });
  const location = new URL(redirectUri);
  location.searchParams.set("code", code);
  if (state !== undefined) {
    location.searchParams.set("state", state);
  }
  return reply.redirect(location.toString());
}

async function token(
  db: AppDatabase,
  request: FastifyRequest,
  reply: FastifyReply,
  projectId: string,
  profile: Oauth2Config,
  body: Buffer | undefined,
): Promise<unknown> {
  const params = new URLSearchParams((body ?? Buffer.alloc(0)).toString("utf8"));
  const grant = params.get("grant_type");
  const presented = clientCredentials(request, params);
  if (presented === undefined) {
    return invalidClient(reply);
  }
  const client = await getOauthClientByClientId(db.orm, projectId, presented.id);
  const hash = sha256Hex(presented.secret);
  const dummy = "0".repeat(64);
  const secretOk = safeEqual(hash, client?.client_secret_hash ?? dummy);
  if (client === undefined || !secretOk) {
    return invalidClient(reply);
  }
  if (grant === "authorization_code") {
    return authorizationCode(db, reply, projectId, profile, client.client_id, params);
  }
  if (grant === "client_credentials") {
    return clientCredentialsGrant(reply, profile, client.client_id, params.get("scope") ?? undefined);
  }
  if (grant === null) {
    return oauthError(reply, 400, "invalid_request", "grant_type is required");
  }
  return oauthError(reply, 400, "unsupported_grant_type");
}

async function authorizationCode(
  db: AppDatabase,
  reply: FastifyReply,
  projectId: string,
  profile: Oauth2Config,
  clientId: string,
  params: URLSearchParams,
): Promise<unknown> {
  const code = params.get("code") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  if (code.length === 0 || code.length > 256 || redirectUri.length === 0) {
    return oauthError(reply, 400, "invalid_grant");
  }
  const row = await takeOauthCode(db.orm, sha256Hex(code), Date.now());
  if (
    row === undefined ||
    row.project_id !== projectId ||
    row.client_id !== clientId ||
    row.redirect_uri !== redirectUri
  ) {
    return oauthError(reply, 400, "invalid_grant");
  }
  if (row.code_challenge !== null) {
    const verifier = params.get("code_verifier") ?? "";
    if (
      row.code_challenge_method !== "S256" ||
      !PKCE.test(verifier) ||
      !safeEqual(pkceS256(verifier), row.code_challenge)
    ) {
      return oauthError(reply, 400, "invalid_grant");
    }
  } else if (params.get("code_verifier") !== null) {
    return oauthError(reply, 400, "invalid_grant");
  }
  return accessToken(reply, profile, clientId, row.scope);
}

function clientCredentialsGrant(
  reply: FastifyReply,
  profile: Oauth2Config,
  clientId: string,
  scope: string | undefined,
): unknown {
  const granted = grantScopes(scope, profile.scopes);
  if (granted === undefined) {
    return oauthError(reply, 400, "invalid_scope");
  }
  return accessToken(reply, profile, clientId, granted);
}

function accessToken(
  reply: FastifyReply,
  profile: Oauth2Config,
  clientId: string,
  scope: string,
): unknown {
  const iat = unixNow();
  const exp = iat + profile.ttl_sec;
  const token = signJwt(profile.secret, { scope, client_id: clientId, iat, exp });
  return reply.code(200).send({
    access_token: token,
    token_type: "Bearer",
    expires_in: profile.ttl_sec,
    scope,
  });
}

function clientCredentials(
  request: FastifyRequest,
  params: URLSearchParams,
): { id: string; secret: string } | undefined {
  const basic = basicPair(headerValue(request.headers, "authorization"));
  const id = params.get("client_id");
  const secret = params.get("client_secret");
  if (basic !== undefined && id !== null && (basic.id !== id || basic.secret !== secret)) {
    return undefined;
  }
  if (basic !== undefined) {
    return basic;
  }
  if (id === null || secret === null || id === "" || secret === "") {
    return undefined;
  }
  return { id, secret };
}

function basicPair(header: string | undefined): { id: string; secret: string } | undefined {
  if (header === undefined) {
    return undefined;
  }
  const match = /^basic\s+(\S+)$/i.exec(header.trim());
  if (match === null) {
    return undefined;
  }
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const index = decoded.indexOf(":");
  if (index < 0) {
    return undefined;
  }
  return { id: decoded.slice(0, index), secret: decoded.slice(index + 1) };
}

export function pkceS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function grantScopes(requested: string | undefined, allowed: string[]): string | undefined {
  if (requested === undefined || requested.trim() === "") {
    return allowed.join(" ");
  }
  const asked = requested.split(" ").filter((part) => part !== "");
  if (asked.length === 0 || asked.some((scope) => !allowed.includes(scope))) {
    return undefined;
  }
  return [...new Set(asked)].join(" ");
}

function readUris(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : [];
  } catch {
    return [];
  }
}

function queryString(query: unknown, name: string): string | undefined | null {
  if (typeof query !== "object" || query === null || !Object.hasOwn(query, name)) {
    return undefined;
  }
  const value = (query as Record<string, unknown>)[name];
  return typeof value === "string" ? value : null;
}

function redirectError(reply: FastifyReply, redirectUri: string, error: string, state: string | undefined) {
  const location = new URL(redirectUri);
  location.searchParams.set("error", error);
  if (state !== undefined) {
    location.searchParams.set("state", state);
  }
  return reply.redirect(location.toString());
}

function invalidClient(reply: FastifyReply) {
  return reply
    .code(401)
    .header("WWW-Authenticate", 'Basic realm="Mockrathon"')
    .send({ error: "invalid_client" });
}

function oauthError(reply: FastifyReply, status: number, error: string, description?: string) {
  return reply.code(status).send({
    error,
    ...(description === undefined ? {} : { error_description: description }),
  });
}
