import { createHash, randomBytes } from "node:crypto";
import { safeEqual } from "./secrets.js";

const NONCE_TTL_MS = 5 * 60 * 1000;
const NONCE_CAP = 10_000;

type Nonce = { opaque: string; expiresAt: number; nc: number };

// shortcut: nonce cache is process memory and is empty after a restart.
const nonces = new Map<string, Nonce>();

export function digestResponse(input: {
  username: string;
  realm: string;
  password: string;
  method: string;
  uri: string;
  nonce: string;
  nc: string;
  cnonce: string;
  qop: string;
}): string {
  const ha1 = md5(`${input.username}:${input.realm}:${input.password}`);
  const ha2 = md5(`${input.method}:${input.uri}`);
  return md5(`${ha1}:${input.nonce}:${input.nc}:${input.cnonce}:${input.qop}:${ha2}`);
}

export function digestChallenge(realm: string, stale = false): string {
  const nonce = randomBytes(16).toString("hex");
  const opaque = randomBytes(16).toString("hex");
  remember(nonce, opaque);
  const stalePart = stale ? ", stale=true" : "";
  return `Digest realm="${realm}", nonce="${nonce}", opaque="${opaque}", algorithm=MD5, qop="auth"${stalePart}`;
}

export function verifyDigest(input: {
  header: string;
  method: string;
  uri: string;
  realm: string;
  users: { username: string; password: string }[];
}): { ok: true } | { ok: false; stale: boolean } {
  const match = /^digest\s+([\s\S]+)$/i.exec(input.header.trim());
  if (match === null) {
    return { ok: false, stale: false };
  }
  const params = parseAuthParams(match[1]);
  const nonce = params.nonce;
  const nc = params.nc;
  if (
    nonce === undefined ||
    nc === undefined ||
    params.username === undefined ||
    params.realm === undefined ||
    params.uri === undefined ||
    params.response === undefined ||
    params.opaque === undefined ||
    params.cnonce === undefined ||
    params.qop === undefined
  ) {
    return { ok: false, stale: false };
  }
  const entry = nonces.get(nonce);
  if (entry === undefined) {
    return { ok: false, stale: false };
  }
  if (entry.expiresAt <= Date.now()) {
    nonces.delete(nonce);
    return { ok: false, stale: true };
  }
  const algorithm = params.algorithm;
  const count = Number.parseInt(nc, 16);
  if (
    params.realm !== input.realm ||
    params.uri !== input.uri ||
    params.qop !== "auth" ||
    (algorithm !== undefined && algorithm.toUpperCase() !== "MD5") ||
    !safeEqual(params.opaque, entry.opaque) ||
    !/^[0-9a-f]{8}$/i.test(nc) ||
    count <= entry.nc
  ) {
    return { ok: false, stale: false };
  }
  let matched = false;
  for (const user of input.users) {
    const expected = digestResponse({
      username: params.username,
      realm: input.realm,
      password: user.password,
      method: input.method.toUpperCase(),
      uri: input.uri,
      nonce,
      nc,
      cnonce: params.cnonce,
      qop: "auth",
    });
    matched =
      (safeEqual(user.username, params.username) &&
        safeEqual(expected.toLowerCase(), params.response.toLowerCase())) ||
      matched;
  }
  if (!matched) {
    return { ok: false, stale: false };
  }
  entry.nc = count;
  return { ok: true };
}

export function parseAuthParams(input: string): Record<string, string> {
  const params: Record<string, string> = {};
  const re = /([A-Za-z][A-Za-z0-9_-]*)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^,\s"]*))/g;
  for (const match of input.matchAll(re)) {
    const quoted = match[2];
    params[match[1].toLowerCase()] = quoted !== undefined ? quoted.replace(/\\(.)/g, "$1") : (match[3] ?? "");
  }
  return params;
}

function remember(nonce: string, opaque: string): void {
  const now = Date.now();
  for (const [key, entry] of nonces) {
    if (entry.expiresAt <= now) {
      nonces.delete(key);
    }
  }
  if (nonces.size >= NONCE_CAP) {
    const oldest = nonces.keys().next().value;
    if (oldest !== undefined) {
      nonces.delete(oldest);
    }
  }
  nonces.set(nonce, { opaque, expiresAt: now + NONCE_TTL_MS, nc: 0 });
}

function md5(value: string): string {
  return createHash("md5").update(value).digest("hex");
}
