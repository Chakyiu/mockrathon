import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 32;
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;

export const SESSION_COOKIE = "mockrathon_session";
export const MIN_PASSWORD_LENGTH = 12;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptBuf(password, salt, KEY_LEN, scryptOptions());
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }
  const salt = Buffer.from(parts[4] ?? "", "hex");
  const expected = Buffer.from(parts[5] ?? "", "hex");
  if (salt.length === 0 || expected.length === 0) {
    return false;
  }
  const actual = await scryptBuf(password, salt, expected.length, { N: n, r, p, maxmem: 64 * 1024 * 1024 });
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

export function newSecret(prefix: string): { secret: string; hash: string; display: string } {
  const secret = `${prefix}${randomBytes(32).toString("hex")}`;
  return { secret, hash: sha256(secret), display: `${secret.slice(0, 7)}...${secret.slice(-4)}` };
}

export function newSessionToken(): { token: string; hash: string; expiresAt: number } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token), expiresAt: Date.now() + SESSION_MS };
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function writeSessionCookie(reply: FastifyReply, token: string): void {
  reply.header("set-cookie", sessionCookie(token, SESSION_MS / 1000));
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header("set-cookie", sessionCookie("", 0));
}

export function readSessionCookie(request: FastifyRequest): string | undefined {
  const header = request.headers.cookie;
  if (typeof header !== "string") {
    return undefined;
  }
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) {
      continue;
    }
    if (trimmed.slice(0, eq) === SESSION_COOKIE) {
      return decodeURIComponent(trimmed.slice(eq + 1));
    }
  }
  return undefined;
}

export function isLoopback(request: FastifyRequest): boolean {
  const ip = request.ip || request.socket.remoteAddress || "";
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

export function normalizeEmail(value: string): string | undefined {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return undefined;
  }
  return email;
}

export function normalizeName(value: string): string | undefined {
  const name = value.trim();
  if (name.length < 1 || name.length > 80) {
    return undefined;
  }
  return name;
}

export function slugifyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

function sessionCookie(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function scryptOptions(): { N: number; r: number; p: number; maxmem: number } {
  return { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 };
}

function scryptBuf(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, derived) => {
      if (error !== null) {
        reject(error);
        return;
      }
      resolve(derived);
    });
  });
}
