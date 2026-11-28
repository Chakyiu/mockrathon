import type { FastifyRequest } from "fastify";
import { bagOf } from "./match.js";

export type LoggedBody = {
  bytes: Buffer;
  truncated: boolean;
  byteLength: number;
};

const DROPPED_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
]);

const BODY_SECRET_KEYS = new Set(["access_token", "client_secret", "password", "refresh_token"]);

export function storedHeaders(
  headers: FastifyRequest["headers"],
  extra: readonly string[],
): Record<string, string> {
  const drop = new Set(DROPPED_HEADERS);
  for (const name of extra) {
    drop.add(name.toLowerCase());
  }
  const stored: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || drop.has(name.toLowerCase())) {
      continue;
    }
    stored[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  }
  return stored;
}

export function storedQuery(
  query: unknown,
  extra: readonly string[],
): Record<string, string | string[]> | null {
  const drop = new Set(extra.map((name) => name.toLowerCase()));
  const stored: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(bagOf(query))) {
    if (drop.has(name.toLowerCase())) {
      continue;
    }
    stored[name] = value;
  }
  return Object.keys(stored).length === 0 ? null : stored;
}

export function storedBody(
  captured: LoggedBody | undefined,
  contentType: string | undefined,
  limit: number,
  extraKeys: readonly string[],
): { preview: string | null; truncated: number } {
  if (captured === undefined || captured.byteLength === 0) {
    return { preview: null, truncated: 0 };
  }
  const type = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type !== "" && !isTextual(type)) {
    return {
      preview: `<binary ${captured.byteLength} bytes>`,
      truncated: captured.truncated ? 1 : 0,
    };
  }
  const text = redactText(captured.bytes.toString("utf8"), type, extraKeys);
  const cut = text.length > limit;
  return {
    preview: cut ? text.slice(0, limit) : text,
    truncated: cut || captured.truncated ? 1 : 0,
  };
}

function redactText(text: string, type: string, extraKeys: readonly string[]): string {
  const drop = new Set(BODY_SECRET_KEYS);
  for (const name of extraKeys) {
    drop.add(name.toLowerCase());
  }
  if (type === "application/x-www-form-urlencoded") {
    const params = new URLSearchParams(text);
    for (const key of [...params.keys()]) {
      if (drop.has(key.toLowerCase())) {
        params.delete(key);
      }
    }
    return params.toString();
  }
  if (type === "application/json" || type.endsWith("+json")) {
    try {
      const value: unknown = JSON.parse(text);
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          if (drop.has(key.toLowerCase())) {
            delete record[key];
          }
        }
        return JSON.stringify(record);
      }
    } catch {
      return text;
    }
  }
  return text;
}

function isTextual(type: string): boolean {
  return (
    type.startsWith("text/") ||
    type === "application/json" ||
    type === "application/xml" ||
    type === "application/x-www-form-urlencoded" ||
    type.endsWith("+json") ||
    type.endsWith("+xml")
  );
}
