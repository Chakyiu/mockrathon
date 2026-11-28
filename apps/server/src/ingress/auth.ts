import {
  getAuthProfile,
  getDefaultAuthProfile,
  getOauthClientByClientId,
  type AppDatabase,
  type MocksTable,
} from "@mockrathon/db";
import { parseAuthConfig, type ParsedAuth } from "@mockrathon/shared";
import type { FastifyRequest } from "fastify";
import { digestChallenge, verifyDigest } from "./digest.js";
import { readJwt } from "./jwt.js";
import { anyEqual, safeEqual } from "./secrets.js";
import { signatureHex } from "./signature.js";

const BASIC = 'Basic realm="Mockrathon"';
const BEARER = "Bearer";

type SecretNames = { secretHeaders?: string[]; secretQuery?: string[] };

export type AuthDecision =
  | ({ ok: true } & SecretNames)
  | ({
      ok: false;
      status: number;
      error: "unauthorized" | "forbidden";
      challenge?: string;
    } & SecretNames);

type Statuses = { unauthorized_status?: number; forbidden_status?: number };

export async function checkMockAuth(
  db: AppDatabase,
  projectId: string,
  mock: Pick<MocksTable, "id" | "auth_mode" | "auth_profile_id">,
  request: FastifyRequest,
  body: Buffer,
): Promise<AuthDecision> {
  const resolved = await resolveProfile(db, projectId, mock);
  if (resolved === "open") {
    return { ok: true };
  }
  if (resolved === "closed") {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(resolved.config_json) as unknown;
  } catch {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  const parsed = parseAuthConfig(resolved.kind, raw);
  if (!parsed.ok) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return attachSecrets(await evaluate(db, projectId, parsed, request, body), parsed);
}

function attachSecrets(
  decision: AuthDecision,
  parsed: Exclude<ParsedAuth, { ok: false }>,
): AuthDecision {
  if (parsed.kind !== "api_key") {
    return decision;
  }
  if (parsed.config.in === "header") {
    return { ...decision, secretHeaders: [parsed.config.name] };
  }
  return { ...decision, secretQuery: [parsed.config.name] };
}

async function resolveProfile(
  db: AppDatabase,
  projectId: string,
  mock: Pick<MocksTable, "id" | "auth_mode" | "auth_profile_id">,
) {
  if (mock.auth_mode === "inherit") {
    return (await getDefaultAuthProfile(db.orm, projectId)) ?? "open";
  }
  if (mock.auth_mode !== "profile" || mock.auth_profile_id === null) {
    return "closed" as const;
  }
  const profile = await getAuthProfile(db.orm, projectId, mock.auth_profile_id);
  if (profile === undefined || profile.mock_id !== mock.id) {
    return "closed" as const;
  }
  return profile;
}

async function evaluate(
  db: AppDatabase,
  projectId: string,
  parsed: Exclude<ParsedAuth, { ok: false }>,
  request: FastifyRequest,
  body: Buffer,
): Promise<AuthDecision> {
  switch (parsed.kind) {
    case "none":
      return { ok: true };
    case "basic":
      return checkBasic(parsed.config, request);
    case "bearer":
      return checkBearer(parsed.config, request);
    case "jwt":
      return checkJwt(parsed.config, request);
    case "api_key":
      return checkApiKey(parsed.config, request);
    case "oauth2":
      return checkOauth(db, projectId, parsed.config, request);
    case "digest":
      return checkDigest(parsed.config, request);
    case "custom_header":
      return checkHeaders(parsed.config, request);
    case "signature":
      return checkSignature(parsed.config, request, body);
    default:
      return { ok: false, status: 401, error: "unauthorized" };
  }
}

function checkBasic(
  config: { users: { username: string; password: string }[] } & Statuses,
  request: FastifyRequest,
): AuthDecision {
  const creds = basicCredentials(headerValue(request.headers, "authorization"));
  let matched = false;
  const username = creds?.username ?? "";
  const password = creds?.password ?? "";
  for (const user of config.users) {
    matched = (safeEqual(user.username, username) && safeEqual(user.password, password)) || matched;
  }
  if (creds === undefined || !matched) {
    return deny(config, BASIC);
  }
  return { ok: true };
}

function checkBearer(config: { tokens: string[] } & Statuses, request: FastifyRequest): AuthDecision {
  const token = bearerToken(headerValue(request.headers, "authorization"));
  if (token === undefined || !anyEqual(config.tokens, token)) {
    return deny(config, BEARER);
  }
  return { ok: true };
}

function checkJwt(
  config: { secret: string; iss: string; aud: string } & Statuses,
  request: FastifyRequest,
): AuthDecision {
  const token = bearerToken(headerValue(request.headers, "authorization"));
  if (token === undefined) {
    return deny(config, BEARER);
  }
  const read = readJwt(config.secret, token);
  if (!read.ok || read.payload.iss !== config.iss || read.payload.aud !== config.aud) {
    return deny(config, BEARER);
  }
  return { ok: true };
}

function checkApiKey(
  config: { in: "header" | "query"; name: string; keys: string[] } & Statuses,
  request: FastifyRequest,
): AuthDecision {
  const presented =
    config.in === "header" ? headerValue(request.headers, config.name) : queryValue(request.query, config.name);
  if (presented === undefined || !anyEqual(config.keys, presented)) {
    return deny(config);
  }
  return { ok: true };
}

async function checkOauth(
  db: AppDatabase,
  projectId: string,
  config: { secret: string; scopes: string[] } & Statuses,
  request: FastifyRequest,
): Promise<AuthDecision> {
  const token = bearerToken(headerValue(request.headers, "authorization"));
  if (token === undefined) {
    return deny(config, BEARER);
  }
  const read = readJwt(config.secret, token);
  const clientId = read.ok && typeof read.payload.client_id === "string" ? read.payload.client_id : undefined;
  const client =
    clientId === undefined ? undefined : await getOauthClientByClientId(db.orm, projectId, clientId);
  if (!read.ok || client === undefined) {
    return deny(config, BEARER);
  }
  const granted = typeof read.payload.scope === "string" ? read.payload.scope : "";
  if (!scopeCovers(granted, config.scopes)) {
    return forbid(config, 'Bearer error="insufficient_scope"');
  }
  return { ok: true };
}

function checkDigest(
  config: { realm: string; users: { username: string; password: string }[] } & Statuses,
  request: FastifyRequest,
): AuthDecision {
  const header = headerValue(request.headers, "authorization");
  if (header === undefined) {
    return deny(config, digestChallenge(config.realm));
  }
  const result = verifyDigest({
    header,
    method: request.method,
    uri: request.url,
    realm: config.realm,
    users: config.users,
  });
  if (!result.ok) {
    return deny(config, digestChallenge(config.realm, result.stale));
  }
  return { ok: true };
}

function checkHeaders(
  config: { headers: { name: string; value: string }[] } & Statuses,
  request: FastifyRequest,
): AuthDecision {
  let matched = true;
  for (const expected of config.headers) {
    const actual = headerValue(request.headers, expected.name);
    matched = (safeEqual(actual ?? "", expected.value) && actual !== undefined) && matched;
  }
  if (!matched) {
    return deny(config);
  }
  return { ok: true };
}

function checkSignature(
  config: { header: string; secret: string } & Statuses,
  request: FastifyRequest,
  body: Buffer,
): AuthDecision {
  // shortcut: HMAC covers the captured body, capped at 1 MiB. A larger body will not match.
  const presented = headerValue(request.headers, config.header);
  const expected = signatureHex(config.secret, request.method, clientPath(request.url), body);
  const matches = safeEqual((presented ?? "").toLowerCase(), expected.toLowerCase());
  if (presented === undefined || !matches) {
    return deny(config);
  }
  return { ok: true };
}

export function scopeCovers(granted: string, required: readonly string[]): boolean {
  const have = new Set(granted.split(" ").filter((part) => part !== ""));
  return required.every((scope) => have.has(scope));
}

function deny(config: Statuses, challenge?: string): AuthDecision {
  return {
    ok: false,
    status: config.unauthorized_status ?? 401,
    error: "unauthorized",
    challenge,
  };
}

function forbid(config: Statuses, challenge?: string): AuthDecision {
  return {
    ok: false,
    status: config.forbidden_status ?? 403,
    error: "forbidden",
    challenge,
  };
}

export function headerValue(
  headers: FastifyRequest["headers"],
  name: string,
): string | undefined {
  const raw = headers[name.toLowerCase()];
  if (typeof raw === "string" && raw !== "") {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string" && raw[0] !== "") {
    return raw[0];
  }
  return undefined;
}

function queryValue(query: unknown, name: string): string | undefined {
  if (typeof query !== "object" || query === null) {
    return undefined;
  }
  const value = (query as Record<string, unknown>)[name];
  return typeof value === "string" && value !== "" ? value : undefined;
}

function bearerToken(header: string | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  const match = /^bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1];
}

function basicCredentials(
  header: string | undefined,
): { username: string; password: string } | undefined {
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
  return { username: decoded.slice(0, index), password: decoded.slice(index + 1) };
}

function clientPath(rawUrl: string): string {
  try {
    return new URL(rawUrl, "http://127.0.0.1").pathname;
  } catch {
    const end = rawUrl.indexOf("?");
    return end === -1 ? rawUrl : rawUrl.slice(0, end);
  }
}
