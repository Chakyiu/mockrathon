import { createHmac } from "node:crypto";
import { safeEqual } from "./secrets.js";

const TOKEN_MAX = 8192;

export function unixNow(): number {
  return Math.floor(Date.now() / 1000);
}

export function signJwt(secret: string, payload: Record<string, unknown>): string {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64Url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const signature = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${signature}`;
}

export function readJwt(
  secret: string,
  token: string,
): { ok: true; payload: Record<string, unknown> } | { ok: false } {
  if (token.length === 0 || token.length > TOKEN_MAX) {
    return { ok: false };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    return { ok: false };
  }
  const [encodedHeader, encodedPayload, signature] = parts;
  let header: unknown;
  try {
    header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")) as unknown;
  } catch {
    return { ok: false };
  }
  if (!isRecord(header) || header.alg !== "HS256") {
    return { ok: false };
  }
  const expected = createHmac("sha256", secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");
  if (!safeEqual(signature, expected)) {
    return { ok: false };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as unknown;
  } catch {
    return { ok: false };
  }
  if (!isRecord(payload) || !Number.isInteger(payload.exp) || (payload.exp as number) <= unixNow()) {
    return { ok: false };
  }
  if (payload.nbf !== undefined && (!Number.isInteger(payload.nbf) || (payload.nbf as number) > unixNow())) {
    return { ok: false };
  }
  return { ok: true, payload };
}

function base64Url(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
