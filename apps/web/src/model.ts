import {
  AUTH_KINDS,
  DEFAULT_MAX_ASSET_BYTES,
  isPathTemplate,
  type AuthKind,
} from "@mockrathon/shared";

export { DEFAULT_MAX_ASSET_BYTES };

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export const TABS = ["overview", "match", "respond", "script", "auth", "test"] as const;
export type Tab = (typeof TABS)[number];
export type Format = "json" | "xml" | "text" | "binary" | "none" | "script";
export type AuthMode = "inherit" | AuthKind;
export type PredicateOp = "eq" | "contains" | "exists" | "absent";

export type Predicate = { name: string; op: PredicateOp; value: string };
export type Header = { name: string; value: string };
export type AssetRef = {
  id: string;
  filename: string;
  content_type: string;
  byte_size: number;
};

export type AuthState = {
  mode: AuthMode;
  profileId: string | null;
  username: string;
  password: string;
  token: string;
  secret: string;
  iss: string;
  aud: string;
  apiIn: "header" | "query";
  apiName: string;
  apiKey: string;
  scopes: string;
  realm: string;
  headerName: string;
  headerValue: string;
};

export type CaseDraft = {
  key: string;
  id: string | null;
  name: string;
  description: string;
  enabled: boolean;
  query: Predicate[];
  headerPredicates: Predicate[];
  bodyMatchKind: "none" | "json" | "raw";
  bodyMatchText: string;
  status: number;
  delay: number;
  responseHeaders: Header[];
  format: Format;
  bodyText: string;
  asset: AssetRef | null;
  script: string;
  auth: AuthState;
};

export type Draft = {
  method: string;
  path: string;
  enabled: boolean;
  folderId: string | null;
  cases: CaseDraft[];
  removedIds: string[];
};

export type ServerMock = {
  id: string;
  folder_id: string | null;
  name: string;
  description: string | null;
  enabled: boolean;
  case_enabled: boolean;
  method: string;
  path_template: string;
  priority: number;
  delay_ms: number;
  response_status: number;
  response_headers: Header[];
  body: unknown;
  body_text: string | null;
  body_kind: string;
  asset_id: string | null;
  match_query: unknown;
  match_headers: unknown;
  match_body: unknown;
  response_mode: string;
  script_source: string | null;
  auth_mode: string;
  auth_profile_id: string | null;
  created_at: number;
};

export type Profile = {
  id: string;
  mock_id: string | null;
  name: string;
  kind: string;
  config: unknown;
};

export type Folder = {
  id: string;
  name: string;
  parent_id: string | null;
  position: number;
};

export const DEFAULT_SCRIPT = `function handle(request) {
  return {
    status: 200,
    body: { ok: true }
  };
}
`;

const AUTO_TYPE: Partial<Record<Format, string>> = {
  json: "application/json",
  xml: "application/xml",
  text: "text/plain",
};

export function emptyAuth(): AuthState {
  return {
    mode: "inherit",
    profileId: null,
    username: "",
    password: "",
    token: "",
    secret: "",
    iss: "",
    aud: "",
    apiIn: "header",
    apiName: "X-Api-Key",
    apiKey: "",
    scopes: "",
    realm: "Mockrathon",
    headerName: "",
    headerValue: "",
  };
}

export function kindLabel(kind: string): string {
  switch (kind) {
    case "none":
      return "No auth";
    case "basic":
      return "Basic";
    case "bearer":
      return "Bearer";
    case "jwt":
      return "JWT";
    case "api_key":
      return "API key";
    case "oauth2":
      return "OAuth 2.0";
    case "digest":
      return "Digest";
    case "custom_header":
      return "Custom header";
    case "signature":
      return "Signature";
    default:
      return "Inherit workspace default";
  }
}

export function blankDraft(method = "GET", path = "/"): Draft {
  return {
    method,
    path,
    enabled: true,
    folderId: null,
    removedIds: [],
    cases: [blankCase("Otherwise")],
  };
}

/** Client draft id. `crypto.randomUUID` is missing on plain HTTP (a LAN builder). */
export function newKey(): string {
  const web = globalThis.crypto;
  if (typeof web?.randomUUID === "function") {
    return web.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof web?.getRandomValues === "function") {
    web.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function blankCase(name: string): CaseDraft {
  return {
    key: newKey(),
    id: null,
    name,
    description: "",
    enabled: true,
    query: [],
    headerPredicates: [],
    bodyMatchKind: "none",
    bodyMatchText: "",
    status: 200,
    delay: 0,
    responseHeaders: [{ name: "Content-Type", value: "application/json" }],
    format: "json",
    bodyText: '{\n  "ok": true\n}',
    asset: null,
    script: DEFAULT_SCRIPT,
    auth: emptyAuth(),
  };
}

export function groupDrafts(mocks: ServerMock[], profiles: Profile[], assets: AssetRef[]): Draft[] {
  const groups = new Map<string, ServerMock[]>();
  for (const mock of mocks) {
    const key = `${mock.method}\n${mock.path_template}`;
    const list = groups.get(key) ?? [];
    list.push(mock);
    groups.set(key, list);
  }
  return [...groups.values()].map((list) => draftFromMocks(list, profiles, assets));
}

export function draftFromMocks(mocks: ServerMock[], profiles: Profile[], assets: AssetRef[]): Draft {
  const otherwise = [...mocks].sort(
    (left, right) => left.priority - right.priority || left.created_at - right.created_at,
  )[0];
  const named = [...mocks]
    .filter((mock) => mock.id !== otherwise.id)
    .sort((left, right) => right.priority - left.priority || left.created_at - right.created_at);
  const anchor = otherwise;
  return {
    method: anchor.method,
    path: anchor.path_template,
    enabled: anchor.enabled,
    folderId: anchor.folder_id,
    removedIds: [],
    cases: [...named, otherwise].map((mock) => caseFromMock(mock, profiles, assets)),
  };
}

export function caseLabel(draft: Draft, item: CaseDraft): string {
  if (draft.cases.at(-1)?.key === item.key) {
    return "Otherwise";
  }
  return item.name.trim() || "Case";
}

export function pathParams(template: string): string[] {
  const names: string[] = [];
  for (const part of template.split("/")) {
    if (part.startsWith(":") && /^:[A-Za-z_][A-Za-z0-9_]*$/.test(part)) {
      names.push(part.slice(1));
    }
  }
  return names;
}

export function fillPath(template: string, params: Record<string, string>): string {
  return template
    .split("/")
    .map((part) => {
      if (part.startsWith(":")) {
        return encodeURIComponent(params[part.slice(1)] || "1");
      }
      if (part === "*") {
        return encodeURIComponent(params["*"] || "file");
      }
      return part;
    })
    .join("/");
}

export function tryUrl(
  origin: string,
  slug: string,
  template: string,
  params: Record<string, string>,
  query: string,
): string {
  const path = fillPath(template, params);
  const suffix = query === "" ? "" : query.startsWith("?") ? query : `?${query}`;
  return `${origin}/p/${encodeURIComponent(slug)}${path}${suffix}`;
}

export function duplicatePath(template: string, taken: Set<string>): string {
  for (let index = 0; index < 50; index += 1) {
    const suffix = index === 0 ? "copy" : `copy-${index}`;
    const next = `${template}/${suffix}`;
    if (isPathTemplate(next) && !taken.has(next)) {
      return next;
    }
  }
  return template;
}

export function jsonIssue(text: string): string | null {
  if (text.trim() === "") {
    return "JSON is empty.";
  }
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    const message = error instanceof SyntaxError ? error.message : "Invalid JSON";
    const at = /position (\d+)/.exec(message);
    if (at === null) {
      return message;
    }
    const line = text.slice(0, Number(at[1])).split("\n").length;
    const detail = message.replace(/\s+in JSON at position \d+$/, "");
    return `Line ${line}: ${detail.charAt(0).toLowerCase()}${detail.slice(1)}`;
  }
}

export function formatJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

export function xmlIssue(text: string): string | null {
  if (text.trim() === "") {
    return "XML is empty.";
  }
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const error = doc.querySelector("parsererror");
  if (error === null) {
    return null;
  }
  const message = error.textContent?.replace(/\s+/g, " ").trim() || "XML is not valid.";
  return message.length > 180 ? `${message.slice(0, 180)}…` : message;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}

export function draftIssue(draft: Draft): { message: string; tab: Tab } | null {
  if (!isPathTemplate(draft.path)) {
    return {
      message: draft.path.startsWith("/")
        ? "That path is not a valid template."
        : "Add a path that starts with /.",
      tab: "match",
    };
  }
  for (const item of draft.cases) {
    const label = caseLabel(draft, item);
    const match = predicateIssue(item.query, "query") ?? predicateIssue(item.headerPredicates, "header");
    if (match !== null && draft.cases.at(-1)?.key !== item.key) {
      return { message: `${label}: ${match}`, tab: "match" };
    }
    if (item.bodyMatchKind === "json" && draft.cases.at(-1)?.key !== item.key) {
      const issue = jsonIssue(item.bodyMatchText);
      if (issue !== null) {
        return { message: `${label}: ${issue}`, tab: "match" };
      }
      const parsed = JSON.parse(item.bodyMatchText) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { message: `${label}: body match must be a JSON object.`, tab: "match" };
      }
    }
    if (!Number.isInteger(item.status) || item.status < 100 || item.status > 599) {
      return { message: `${label}: status must be from 100 to 599.`, tab: "respond" };
    }
    if (!Number.isInteger(item.delay) || item.delay < 0 || item.delay > 60_000) {
      return { message: `${label}: delay must be from 0 to 60000 milliseconds.`, tab: "respond" };
    }
    const headers = headerIssue(item.responseHeaders);
    if (headers !== null) {
      return { message: `${label}: ${headers}`, tab: "respond" };
    }
    if (item.format === "json") {
      const issue = jsonIssue(item.bodyText);
      if (issue !== null) {
        return { message: `${label}: ${issue}`, tab: "respond" };
      }
    }
    if (item.format === "xml") {
      const issue = xmlIssue(item.bodyText);
      if (issue !== null) {
        return { message: `${label}: ${issue}`, tab: "respond" };
      }
    }
    if (item.format === "binary" && item.asset === null) {
      return { message: `${label}: choose a file.`, tab: "respond" };
    }
    if (item.format === "script" && !/function\s+handle\s*\(/.test(item.script)) {
      return { message: `${label}: the script must define function handle.`, tab: "script" };
    }
    const auth = authIssue(item.auth);
    if (auth !== null) {
      return { message: `${label}: ${auth}`, tab: "auth" };
    }
  }
  return null;
}

export function caseBody(draft: Draft, item: CaseDraft, index: number): Record<string, unknown> {
  const last = index === draft.cases.length - 1;
  const priority = last ? 0 : (draft.cases.length - 1 - index) * 10;
  const body: Record<string, unknown> = {
    name: last ? "Otherwise" : item.name.trim() || "Case",
    description: item.description,
    folder_id: draft.folderId,
    method: draft.method,
    path_template: draft.path,
    priority,
    delay_ms: item.delay,
    response_status: item.status,
    response_headers: cleanHeaders(item.responseHeaders),
    enabled: draft.enabled,
    case_enabled: item.enabled,
    match_query: last ? [] : cleanPredicates(item.query),
    match_headers: last ? [] : cleanPredicates(item.headerPredicates),
    match_body: last ? null : matchBody(item),
  };
  if (item.format === "script") {
    body.response_mode = "script";
    body.script_source = item.script;
    return body;
  }
  body.response_mode = "static";
  if (item.id !== null) {
    body.script_source = "";
  }
  if (item.format === "json") {
    body.body_kind = "json";
    body.body = JSON.parse(item.bodyText);
  } else if (item.format === "xml" || item.format === "text") {
    body.body_kind = item.format;
    body.body_text = item.bodyText;
  } else if (item.format === "none") {
    body.body_kind = "empty";
  } else if (item.asset !== null) {
    body.body_kind = "binary";
    body.asset_id = item.asset.id;
  }
  return body;
}

export function authConfig(auth: AuthState): { ok: true; config: unknown } | { ok: false; message: string } {
  const issue = authIssue(auth);
  if (issue !== null) {
    return { ok: false, message: issue };
  }
  switch (auth.mode) {
    case "inherit":
    case "none":
      return { ok: true, config: {} };
    case "basic":
      return { ok: true, config: { users: [{ username: auth.username, password: auth.password }] } };
    case "bearer":
      return { ok: true, config: { tokens: [auth.token] } };
    case "jwt":
      return { ok: true, config: { secret: auth.secret, iss: auth.iss, aud: auth.aud } };
    case "api_key":
      return {
        ok: true,
        config: { in: auth.apiIn, name: auth.apiName.trim(), keys: [auth.apiKey] },
      };
    case "oauth2":
      return {
        ok: true,
        config: {
          secret: auth.secret,
          scopes: auth.scopes.split(/\s+/).filter((scope) => scope !== ""),
          auto_approve: true,
        },
      };
    case "digest":
      return {
        ok: true,
        config: {
          realm: auth.realm.trim() || "Mockrathon",
          users: [{ username: auth.username, password: auth.password }],
        },
      };
    case "custom_header":
      return {
        ok: true,
        config: { headers: [{ name: auth.headerName.trim(), value: auth.headerValue }] },
      };
    case "signature":
      return { ok: true, config: { header: auth.headerName.trim(), secret: auth.secret } };
    default:
      return { ok: false, message: "Unsupported auth." };
  }
}

export function contentTypeFor(format: Format, headers: Header[], keepCustom: boolean): Header[] {
  const next = AUTO_TYPE[format];
  const current = headers.find((header) => header.name.toLowerCase() === "content-type");
  const autos = new Set(Object.values(AUTO_TYPE));
  const custom = current !== undefined && !autos.has(current.value);
  if (keepCustom && custom) {
    return headers;
  }
  const rest = headers.filter((header) => header.name.toLowerCase() !== "content-type");
  if (next === undefined) {
    return rest;
  }
  return [{ name: "Content-Type", value: next }, ...rest];
}

export function isPreviewable(contentType: string): boolean {
  return /^image\/(png|jpeg|gif|webp)$/.test(contentType);
}

function caseFromMock(mock: ServerMock, profiles: Profile[], assets: AssetRef[]): CaseDraft {
  const profile =
    profiles.find((item) => item.id === mock.auth_profile_id) ??
    profiles.find((item) => item.mock_id === mock.id);
  const auth = authFromProfile(profile);
  if (mock.auth_mode !== "profile") {
    auth.mode = "inherit";
  }
  const format = formatOf(mock);
  return {
    key: mock.id,
    id: mock.id,
    name: mock.name,
    description: mock.description ?? "",
    enabled: mock.case_enabled,
    query: asPredicates(mock.match_query),
    headerPredicates: asPredicates(mock.match_headers),
    bodyMatchKind: bodyKind(mock.match_body),
    bodyMatchText: bodyText(mock.match_body),
    status: mock.response_status,
    delay: mock.delay_ms,
    responseHeaders: Array.isArray(mock.response_headers)
      ? mock.response_headers
          .filter((header) => header && typeof header.name === "string")
          .map((header) => ({ name: header.name, value: String(header.value ?? "") }))
      : [],
    format,
    bodyText:
      format === "json"
        ? JSON.stringify(mock.body ?? {}, null, 2)
        : format === "xml" || format === "text"
          ? (mock.body_text ?? "")
          : "",
    asset: assets.find((asset) => asset.id === mock.asset_id) ?? null,
    script: mock.script_source && mock.script_source.trim() !== "" ? mock.script_source : DEFAULT_SCRIPT,
    auth,
  };
}

function formatOf(mock: ServerMock): Format {
  if (mock.response_mode === "script") {
    return "script";
  }
  if (mock.body_kind === "empty") {
    return "none";
  }
  if (mock.body_kind === "binary") {
    return "binary";
  }
  if (mock.body_kind === "xml" || mock.body_kind === "text" || mock.body_kind === "json") {
    return mock.body_kind;
  }
  return "json";
}

export function authFromProfile(profile: Profile | undefined): AuthState {
  const auth = emptyAuth();
  if (profile === undefined) {
    return auth;
  }
  auth.profileId = profile.id;
  auth.mode = isKind(profile.kind) ? profile.kind : "none";
  const config = record(profile.config);
  const user = firstRecord(config.users);
  auth.username = stringField(user.username);
  auth.password = stringField(user.password);
  auth.token = firstString(config.tokens);
  auth.secret = stringField(config.secret);
  auth.iss = stringField(config.iss);
  auth.aud = stringField(config.aud);
  auth.apiIn = config.in === "query" ? "query" : "header";
  auth.apiName = stringField(config.name) || "X-Api-Key";
  auth.apiKey = firstString(config.keys);
  auth.scopes = Array.isArray(config.scopes) ? config.scopes.filter((item) => typeof item === "string").join(" ") : "";
  auth.realm = stringField(config.realm) || "Mockrathon";
  const header = firstRecord(config.headers);
  if (profile.kind === "signature") {
    auth.headerName = stringField(config.header);
    auth.headerValue = "";
  } else {
    auth.headerName = stringField(header.name);
    auth.headerValue = stringField(header.value);
  }
  return auth;
}

function authIssue(auth: AuthState): string | null {
  switch (auth.mode) {
    case "inherit":
    case "none":
      return null;
    case "basic":
    case "digest":
      if (auth.username.trim() === "" || auth.password === "") {
        return "Enter the username and password callers must send.";
      }
      return null;
    case "bearer":
      return auth.token.trim() === "" ? "Enter the bearer token." : null;
    case "jwt":
      if (auth.secret.trim() === "" || auth.iss.trim() === "" || auth.aud.trim() === "") {
        return "JWT needs a secret, an issuer, and an audience.";
      }
      return null;
    case "api_key":
      if (auth.apiName.trim() === "" || auth.apiKey.trim() === "") {
        return "API key needs a parameter name and a value.";
      }
      return null;
    case "oauth2":
      if (auth.secret.trim() === "" || auth.scopes.trim() === "") {
        return "OAuth needs a secret and at least one scope.";
      }
      return null;
    case "custom_header":
      if (auth.headerName.trim() === "") {
        return "Enter the header name.";
      }
      return null;
    case "signature":
      if (auth.headerName.trim() === "" || auth.secret.trim() === "") {
        return "Signature needs a header name and a secret.";
      }
      return null;
    default:
      return "Unsupported auth.";
  }
}

function predicateIssue(items: Predicate[], kind: string): string | null {
  for (const item of items) {
    if (item.name.trim() === "") {
      return `Name the ${kind} condition.`;
    }
  }
  return null;
}

function headerIssue(headers: Header[]): string | null {
  const seen = new Set<string>();
  for (const header of headers) {
    const name = header.name.trim();
    if (name === "" && header.value === "") {
      continue;
    }
    if (name === "") {
      return "A response header is missing a name.";
    }
    const lower = name.toLowerCase();
    if (lower === "content-length" || lower === "transfer-encoding" || lower === "host") {
      return `${name} cannot be set.`;
    }
    if (seen.has(lower)) {
      return `Header ${name} is listed twice.`;
    }
    seen.add(lower);
  }
  return null;
}

function cleanHeaders(headers: Header[]): Header[] {
  return headers
    .filter((header) => header.name.trim() !== "")
    .map((header) => ({ name: header.name.trim(), value: header.value }));
}

function cleanPredicates(items: Predicate[]): { name: string; op: PredicateOp; value?: string }[] {
  return items
    .filter((item) => item.name.trim() !== "")
    .map((item) => {
      const name = item.name.trim();
      if (item.op === "exists" || item.op === "absent") {
        return { name, op: item.op };
      }
      return { name, op: item.op, value: item.value };
    });
}

function matchBody(item: CaseDraft): unknown {
  if (item.bodyMatchKind === "none") {
    return null;
  }
  if (item.bodyMatchKind === "raw") {
    return { type: "raw", match: item.bodyMatchText };
  }
  return { type: "json", match: JSON.parse(item.bodyMatchText) };
}

function asPredicates(value: unknown): Predicate[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const rows: Predicate[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const row = item as { name?: unknown; op?: unknown; value?: unknown };
    if (typeof row.name !== "string") {
      continue;
    }
    if (row.op !== "eq" && row.op !== "contains" && row.op !== "exists" && row.op !== "absent") {
      continue;
    }
    rows.push({ name: row.name, op: row.op, value: typeof row.value === "string" ? row.value : "" });
  }
  return rows;
}

function bodyKind(value: unknown): "none" | "json" | "raw" {
  const row = record(value);
  if (row.type === "json") {
    return "json";
  }
  if (row.type === "raw") {
    return "raw";
  }
  return "none";
}

function bodyText(value: unknown): string {
  const row = record(value);
  if (row.type === "json") {
    return JSON.stringify(row.match ?? {}, null, 2);
  }
  if (row.type === "raw" && typeof row.match === "string") {
    return row.match;
  }
  return "";
}

function isKind(value: string): value is AuthKind {
  return (AUTH_KINDS as readonly string[]).includes(value);
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function firstRecord(value: unknown): Record<string, unknown> {
  if (!Array.isArray(value) || value.length === 0) {
    return {};
  }
  return record(value[0]);
}

function firstString(value: unknown): string {
  if (!Array.isArray(value)) {
    return "";
  }
  const first = value.find((item) => typeof item === "string");
  return typeof first === "string" ? first : "";
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}
