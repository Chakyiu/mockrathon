import { SCRIPT_BODY_MAX_BYTES } from "./limits.js";

const BLOCKED_HEADERS = new Set(["content-length", "transfer-encoding", "host"]);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export type ScriptHttp = {
  status: number;
  headers: { name: string; value: string }[];
  body: Buffer;
  contentType?: string;
};

export function shapeScriptResult(
  value: unknown,
  defaults: { status: number; headers: { name: string; value: string }[] },
): { ok: true; http: ScriptHttp } | { ok: false; message: string } {
  const record = value === undefined || value === null ? {} : value;
  if (!isRecord(record)) {
    return { ok: false, message: "handle must return an object" };
  }
  const status = record.status === undefined ? usableStatus(defaults.status) : record.status;
  if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599) {
    return { ok: false, message: "invalid status" };
  }
  const headers = new Map<string, { name: string; value: string }>();
  for (const header of defaults.headers) {
    headers.set(header.name.toLowerCase(), header);
  }
  if (record.headers !== undefined) {
    if (!isRecord(record.headers) || Object.keys(record.headers).length > 40) {
      return { ok: false, message: "invalid headers" };
    }
    for (const [name, headerValue] of Object.entries(record.headers)) {
      if (!headerOk(name, headerValue)) {
        return { ok: false, message: "invalid headers" };
      }
      headers.set(name.toLowerCase(), { name, value: headerValue });
    }
  }
  if (headers.size > 40) {
    return { ok: false, message: "invalid headers" };
  }
  const hasBody = record.body !== undefined;
  const hasText = record.bodyText !== undefined;
  const hasBase64 = record.bodyBase64 !== undefined;
  if (Number(hasBody) + Number(hasText) + Number(hasBase64) > 1) {
    return { ok: false, message: "return one body field" };
  }
  let body = Buffer.alloc(0);
  let jsonType = false;
  if (hasBody) {
    const encoded = encodeJson(record.body);
    if (!encoded.ok) {
      return encoded;
    }
    body = Buffer.from(encoded.text);
    jsonType = true;
  } else if (hasText) {
    if (typeof record.bodyText !== "string" || Buffer.byteLength(record.bodyText) > SCRIPT_BODY_MAX_BYTES) {
      return { ok: false, message: "invalid bodyText" };
    }
    body = Buffer.from(record.bodyText);
  } else if (hasBase64) {
    if (typeof record.bodyBase64 !== "string" || record.bodyBase64.length > SCRIPT_BODY_MAX_BYTES * 2) {
      return { ok: false, message: "invalid bodyBase64" };
    }
    const decoded = Buffer.from(record.bodyBase64, "base64");
    if (decoded.length > SCRIPT_BODY_MAX_BYTES) {
      return { ok: false, message: "body too large" };
    }
    body = decoded;
  }
  let contentType = headers.get("content-type")?.value;
  if (contentType === undefined && jsonType) {
    contentType = "application/json";
  }
  const list = [...headers.values()].filter((header) => header.name.toLowerCase() !== "content-type");
  return { ok: true, http: { status, headers: list, body, contentType } };
}

function encodeJson(value: unknown): { ok: true; text: string } | { ok: false; message: string } {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    return { ok: false, message: "body is not serializable" };
  }
  if (text === undefined || Buffer.byteLength(text) > SCRIPT_BODY_MAX_BYTES) {
    return { ok: false, message: "body too large" };
  }
  return { ok: true, text };
}

function usableStatus(value: number): number {
  if (Number.isInteger(value) && value >= 100 && value <= 599) {
    return value;
  }
  return 200;
}

function headerOk(name: string, value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 4096 &&
    !/[\r\n\0]/.test(value) &&
    name.length >= 1 &&
    name.length <= 128 &&
    HEADER_NAME.test(name) &&
    !BLOCKED_HEADERS.has(name.toLowerCase())
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
