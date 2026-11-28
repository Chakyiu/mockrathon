import { DEFAULT_MAX_MATCH_BODY_BYTES, isPathTemplate } from "@mockrathon/shared";

// shortcut: OpenAPI $ref is not resolved, and query or header parameters are not imported as matchers.
// shortcut: YAML aliases are rejected by the caller, upgrade if a document uses anchors.

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"] as const;
const BLOCKED_HEADERS = new Set(["content-length", "transfer-encoding", "host"]);

export type PlannedMock = {
  method: string;
  path_template: string;
  name: string;
  tag: string | null;
  status: number;
  headers: { name: string; value: string }[];
  body_kind: "json" | "xml" | "text" | "empty";
  body?: unknown;
  body_text?: string;
};

export type SkippedOperation = { method: string; path: string; reason: string };

export type AuthSuggestion = {
  name: string;
  type: string;
  scheme?: string;
  in?: string;
  parameter?: string;
};

export function planOpenApi(document: unknown):
  | { ok: false; message: string }
  | { ok: true; mocks: PlannedMock[]; skipped: SkippedOperation[]; suggestions: AuthSuggestion[] } {
  const root = asRecord(document);
  if (root === undefined) {
    return { ok: false, message: "OpenAPI document must be an object" };
  }
  const version = root.openapi;
  if (typeof version !== "string" || !/^3\.\d+/.test(version)) {
    return { ok: false, message: "only OpenAPI 3.x is supported" };
  }
  const paths = asRecord(root.paths);
  if (paths === undefined) {
    return { ok: false, message: "paths is required" };
  }
  const mocks: PlannedMock[] = [];
  const skipped: SkippedOperation[] = [];
  const seen = new Set<string>();
  for (const [path, rawItem] of Object.entries(paths)) {
    const item = asRecord(rawItem);
    if (item === undefined) {
      skipped.push({ method: "*", path, reason: "path item must be an object" });
      continue;
    }
    if ("$ref" in item) {
      skipped.push({ method: "*", path, reason: "unsupported $ref" });
      continue;
    }
    const template = openApiPath(path);
    for (const method of METHODS) {
      if (!(method in item)) {
        continue;
      }
      const operation = asRecord(item[method]);
      if (operation === undefined) {
        skipped.push({ method: method.toUpperCase(), path, reason: "operation must be an object" });
        continue;
      }
      if ("$ref" in operation) {
        skipped.push({ method: method.toUpperCase(), path, reason: "unsupported $ref" });
        continue;
      }
      if (template === undefined) {
        skipped.push({ method: method.toUpperCase(), path, reason: "invalid path" });
        continue;
      }
      const key = `${method.toUpperCase()} ${template}`;
      if (seen.has(key)) {
        skipped.push({
          method: method.toUpperCase(),
          path: template,
          reason: "method and path already exist",
        });
        continue;
      }
      const planned = planOperation(method.toUpperCase(), template, operation);
      if (!planned.ok) {
        skipped.push({ method: method.toUpperCase(), path: template, reason: planned.reason });
        continue;
      }
      seen.add(key);
      mocks.push(planned.mock);
    }
  }
  return { ok: true, mocks, skipped, suggestions: suggestionsOf(root) };
}

function planOperation(
  method: string,
  template: string,
  operation: Record<string, unknown>,
): { ok: true; mock: PlannedMock } | { ok: false; reason: string } {
  const body = responseOf(asRecord(operation.responses));
  if (body.body_kind === "json") {
    try {
      if (JSON.stringify(body.body ?? {}).length > DEFAULT_MAX_MATCH_BODY_BYTES) {
        return { ok: false, reason: "example is too large" };
      }
    } catch {
      return { ok: false, reason: "example is not valid JSON" };
    }
  }
  if ((body.body_text?.length ?? 0) > DEFAULT_MAX_MATCH_BODY_BYTES) {
    return { ok: false, reason: "example is too large" };
  }
  return {
    ok: true,
    mock: {
      method,
      path_template: template,
      name: operationName(method, template, operation),
      tag: firstTag(operation),
      status: body.status,
      headers: body.headers,
      body_kind: body.body_kind,
      body: body.body,
      body_text: body.body_text,
    },
  };
}

function openApiPath(path: string): string | undefined {
  if (!path.startsWith("/")) {
    return undefined;
  }
  const converted = path.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ":$1");
  if (converted.includes("{") || converted.includes("}")) {
    return undefined;
  }
  return isPathTemplate(converted) ? converted : undefined;
}

function operationName(method: string, template: string, operation: Record<string, unknown>): string {
  const operationId = typeof operation.operationId === "string" ? operation.operationId.trim() : "";
  const summary = typeof operation.summary === "string" ? operation.summary.trim() : "";
  const name = operationId || summary || `${method} ${template}`;
  return name.slice(0, 200);
}

function firstTag(operation: Record<string, unknown>): string | null {
  if (!Array.isArray(operation.tags)) {
    return null;
  }
  const tag = operation.tags.find((item) => typeof item === "string" && item.trim() !== "");
  return typeof tag === "string" ? tag.trim().slice(0, 200) : null;
}

function responseOf(responses: Record<string, unknown> | undefined): {
  status: number;
  headers: { name: string; value: string }[];
  body_kind: "json" | "xml" | "text" | "empty";
  body?: unknown;
  body_text?: string;
} {
  if (responses === undefined) {
    return { status: 200, headers: [], body_kind: "json", body: {} };
  }
  const preferred = ["200", "201", "202", "204", "default"];
  const keys = Object.keys(responses);
  const ordered = [
    ...preferred.filter((key) => key in responses),
    ...keys.filter((key) => /^\d{3}$/.test(key) && key.startsWith("2") && !preferred.includes(key)).sort(),
    ...keys.filter((key) => /^\d{3}$/.test(key) && !key.startsWith("2")).sort(),
  ];
  for (const key of ordered) {
    const response = asRecord(responses[key]);
    if (response === undefined || "$ref" in response) {
      continue;
    }
    const status = key === "default" ? 200 : Number(key);
    if (!Number.isInteger(status) || status < 100 || status > 599) {
      continue;
    }
    return bodyOf(status, response);
  }
  return { status: 200, headers: [], body_kind: "json", body: {} };
}

function bodyOf(
  status: number,
  response: Record<string, unknown>,
): {
  status: number;
  headers: { name: string; value: string }[];
  body_kind: "json" | "xml" | "text" | "empty";
  body?: unknown;
  body_text?: string;
} {
  const headers = headersOf(asRecord(response.headers));
  if (status === 204 || status === 304) {
    return { status, headers, body_kind: "empty" };
  }
  const content = asRecord(response.content);
  if (content === undefined) {
    return { status, headers, body_kind: "json", body: {} };
  }
  const type = pickType(Object.keys(content));
  const media = type === undefined ? undefined : asRecord(content[type]);
  const example = media === undefined ? undefined : mediaExample(media);
  if (type !== undefined && isXml(type) && typeof example === "string") {
    return { status, headers, body_kind: "xml", body_text: example };
  }
  if (type !== undefined && isText(type) && typeof example === "string") {
    return { status, headers, body_kind: "text", body_text: example };
  }
  return { status, headers, body_kind: "json", body: example === undefined ? {} : example };
}

function pickType(types: string[]): string | undefined {
  const json = types.find((type) => type === "application/json" || type.endsWith("+json") || type.includes("json"));
  if (json !== undefined) {
    return json;
  }
  const xml = types.find((type) => isXml(type));
  if (xml !== undefined) {
    return xml;
  }
  const text = types.find((type) => type === "text/plain" || type.startsWith("text/"));
  return text ?? types[0];
}

function isXml(type: string): boolean {
  return type.includes("xml");
}

function isText(type: string): boolean {
  return type.startsWith("text/") && !isXml(type);
}

function mediaExample(media: Record<string, unknown>): unknown {
  if ("example" in media) {
    return media.example;
  }
  const examples = asRecord(media.examples);
  if (examples !== undefined) {
    for (const item of Object.values(examples)) {
      const example = asRecord(item);
      if (example !== undefined && "value" in example) {
        return example.value;
      }
    }
  }
  const schema = asRecord(media.schema);
  if (schema !== undefined && "example" in schema) {
    return schema.example;
  }
  return undefined;
}

function headersOf(headers: Record<string, unknown> | undefined): { name: string; value: string }[] {
  if (headers === undefined) {
    return [];
  }
  const kept: { name: string; value: string }[] = [];
  const seen = new Set<string>();
  for (const [name, raw] of Object.entries(headers)) {
    const value = headerExample(raw);
    if (value === undefined || !usableHeader(name, value) || seen.has(name.toLowerCase())) {
      continue;
    }
    seen.add(name.toLowerCase());
    kept.push({ name, value });
    if (kept.length === 40) {
      break;
    }
  }
  return kept;
}

function headerExample(raw: unknown): string | undefined {
  const header = asRecord(raw);
  if (header === undefined || "$ref" in header) {
    return undefined;
  }
  if (typeof header.example === "string") {
    return header.example;
  }
  const schema = asRecord(header.schema);
  if (schema !== undefined && typeof schema.example === "string") {
    return schema.example;
  }
  return undefined;
}

function usableHeader(name: string, value: string): boolean {
  if (name.length === 0 || name.length > 128 || value.length > 4096 || /[\r\n\0]/.test(value)) {
    return false;
  }
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
    return false;
  }
  return !BLOCKED_HEADERS.has(name.toLowerCase());
}

function suggestionsOf(root: Record<string, unknown>): AuthSuggestion[] {
  const components = asRecord(root.components);
  const schemes = asRecord(components?.securitySchemes);
  if (schemes === undefined) {
    return [];
  }
  const suggestions: AuthSuggestion[] = [];
  for (const [name, raw] of Object.entries(schemes)) {
    const scheme = asRecord(raw);
    if (scheme === undefined || typeof scheme.type !== "string" || "$ref" in scheme) {
      continue;
    }
    suggestions.push({
      name: name.slice(0, 200),
      type: scheme.type,
      scheme: typeof scheme.scheme === "string" ? scheme.scheme : undefined,
      in: typeof scheme.in === "string" ? scheme.in : undefined,
      parameter: typeof scheme.name === "string" ? scheme.name : undefined,
    });
  }
  return suggestions;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}
