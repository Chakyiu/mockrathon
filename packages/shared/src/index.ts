import { z } from "zod";

export const unmatchedMockBody = { error: "no_mock_matched" } as const;

const METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "*",
]);

const BLOCKED_HEADERS = new Set(["content-length", "transfer-encoding", "host"]);

export function isPathTemplate(value: string): boolean {
  if (value.length === 0 || value.length > 512 || !value.startsWith("/")) {
    return false;
  }
  if (value.includes("//") || (value !== "/" && value.endsWith("/"))) {
    return false;
  }
  if (value === "/.mockrathon" || value.startsWith("/.mockrathon/")) {
    return false;
  }
  const parts = value === "/" ? [] : value.slice(1).split("/");
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === "." || part === "..") {
      return false;
    }
    if (part === "*") {
      if (index !== parts.length - 1) {
        return false;
      }
      continue;
    }
    if (part.startsWith(":")) {
      if (!/^:[A-Za-z_][A-Za-z0-9_]*$/.test(part)) {
        return false;
      }
      continue;
    }
    if (!/^[A-Za-z0-9._~-]+$/.test(part)) {
      return false;
    }
  }
  return true;
}

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(63)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const methodSchema = z
  .string()
  .trim()
  .min(1)
  .max(16)
  .toUpperCase()
  .refine((value) => METHODS.has(value), "unsupported method");

const headerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/),
  value: z.string().max(4096).refine((value) => !/[\r\n\0]/.test(value)),
});

const responseHeadersSchema = z
  .array(headerSchema)
  .max(40)
  .refine((headers) => {
    const seen = new Set<string>();
    for (const header of headers) {
      const name = header.name.toLowerCase();
      if (BLOCKED_HEADERS.has(name) || seen.has(name)) {
        return false;
      }
      seen.add(name);
    }
    return true;
  }, "invalid response headers");

export const DEFAULT_MAX_MATCH_BODY_BYTES = 1024 * 1024;
export const HARD_MAX_MATCH_BODY_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_ASSET_BYTES = 25 * 1024 * 1024;

const BODY_KINDS = ["empty", "json", "xml", "text", "binary"] as const;
export type BodyKind = (typeof BODY_KINDS)[number];

export const fieldPredicateSchema = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(256)
      .refine((value) => !/[\r\n\0]/.test(value), "invalid name"),
    op: z.enum(["eq", "contains", "exists", "absent"]),
    value: z.string().max(8192).optional(),
  })
  .refine((predicate) => {
    const needsValue = predicate.op === "eq" || predicate.op === "contains";
    return needsValue ? predicate.value !== undefined : predicate.value === undefined;
  }, "value does not match op");

export const fieldPredicatesSchema = z.array(fieldPredicateSchema).max(32);

const jsonMatchSchema = z.json().refine((value) => {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    JSON.stringify(value).length <= DEFAULT_MAX_MATCH_BODY_BYTES
  );
}, "json match must be an object");

export const matchBodySchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("json"),
    match: jsonMatchSchema,
  }),
  z.strictObject({
    type: z.literal("raw"),
    match: z.string().max(DEFAULT_MAX_MATCH_BODY_BYTES),
  }),
]);

export const sampleRequestSchema = z.strictObject({
  method: methodSchema.refine((value) => value !== "*", "unsupported method"),
  path: z
    .string()
    .min(1)
    .max(2048)
    .refine(
      (value) =>
        value.startsWith("/") &&
        !value.startsWith("//") &&
        !value.includes("?") &&
        !value.includes("#") &&
        !/[\r\n\0]/.test(value),
      "invalid path",
    ),
  query: z.string().max(8192).refine((value) => !/[\r\n\0]/.test(value), "invalid query").default(""),
  headers: z.array(headerSchema).max(40).default([]),
  body: z.string().max(HARD_MAX_MATCH_BODY_BYTES).default(""),
});

const jsonBodySchema = z
  .json()
  .refine((value) => JSON.stringify(value).length <= DEFAULT_MAX_MATCH_BODY_BYTES, "body too large");

const settingsSchema = z
  .record(z.string(), z.json())
  .refine((value) => JSON.stringify(value).length <= 16_384, "settings too large");

export const projectCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema,
  description: z.string().trim().max(4000).nullable().optional(),
  settings: settingsSchema.optional(),
});

export const projectPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  slug: slugSchema.optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  settings: settingsSchema.optional(),
});

const bodyKindSchema = z.enum(BODY_KINDS);

const mockBodyFields = {
  body_kind: bodyKindSchema.optional(),
  body: jsonBodySchema.optional(),
  body_text: z.string().max(DEFAULT_MAX_MATCH_BODY_BYTES).optional(),
  asset_id: z.uuid().optional(),
  match_query: fieldPredicatesSchema.optional(),
  match_headers: fieldPredicatesSchema.optional(),
  match_body: matchBodySchema.nullable().optional(),
};

export const folderCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  parent_id: z.uuid().nullable().optional(),
  position: z.number().int().min(-1_000_000).max(1_000_000).optional(),
});

export const folderPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  parent_id: z.uuid().nullable().optional(),
  position: z.number().int().min(-1_000_000).max(1_000_000).optional(),
});

export const mockCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(4000).nullable().optional(),
  folder_id: z.uuid().nullable().optional(),
  method: methodSchema,
  path_template: z.string().refine(isPathTemplate, "invalid path_template"),
  priority: z.number().int().min(-1_000_000).max(1_000_000).default(0),
  delay_ms: z.number().int().min(0).max(60_000).default(0),
  response_status: z.number().int().min(100).max(599).default(200),
  response_headers: responseHeadersSchema.default([]),
  enabled: z.boolean().default(true),
  case_enabled: z.boolean().default(true),
  response_mode: z.enum(["static", "script"]).default("static"),
  script_source: z
    .string()
    .max(100_000)
    .refine((value) => !value.includes("\0"), "invalid script")
    .optional(),
  auth_mode: z.enum(["inherit", "profile"]).optional(),
  auth_profile_id: z.uuid().nullable().optional(),
  ...mockBodyFields,
});

export const mockPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  folder_id: z.uuid().nullable().optional(),
  method: methodSchema.optional(),
  path_template: z.string().refine(isPathTemplate, "invalid path_template").optional(),
  priority: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  delay_ms: z.number().int().min(0).max(60_000).optional(),
  response_status: z.number().int().min(100).max(599).optional(),
  response_headers: responseHeadersSchema.optional(),
  enabled: z.boolean().optional(),
  case_enabled: z.boolean().optional(),
  response_mode: z.enum(["static", "script"]).optional(),
  script_source: z
    .string()
    .max(100_000)
    .refine((value) => !value.includes("\0"), "invalid script")
    .optional(),
  auth_mode: z.enum(["inherit", "profile"]).optional(),
  auth_profile_id: z.uuid().nullable().optional(),
  ...mockBodyFields,
});

export function parseUuid(value: string): string | undefined {
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export type ProjectCreate = z.infer<typeof projectCreateSchema>;
export type ProjectPatch = z.infer<typeof projectPatchSchema>;
export type FolderCreate = z.infer<typeof folderCreateSchema>;
export type FolderPatch = z.infer<typeof folderPatchSchema>;
export {
  AUTH_KINDS,
  authProfileCreateSchema,
  authProfilePatchSchema,
  jwtMintSchema,
  oauthClientCreateSchema,
  parseAuthConfig,
  type AuthKind,
  type AuthProfileCreate,
  type AuthProfilePatch,
  type JwtMint,
  type Oauth2Config,
  type OauthClientCreate,
  type ParsedAuth,
} from "./auth.js";

export type MockCreate = z.infer<typeof mockCreateSchema>;
export type MockPatch = z.infer<typeof mockPatchSchema>;
export type SampleRequest = z.infer<typeof sampleRequestSchema>;
export type ResponseHeader = z.infer<typeof headerSchema>;
export type FieldPredicate = z.infer<typeof fieldPredicateSchema>;
export type MatchBody = z.infer<typeof matchBodySchema>;

export type MockBodyFields = {
  body_kind?: BodyKind;
  body?: unknown;
  body_text?: string;
  asset_id?: string;
};

export type MockStorage =
  | { ok: false; message: string }
  | { ok: true; skip: true }
  | {
      ok: true;
      skip: false;
      body_kind: BodyKind;
      body_text: string | null;
      asset_id: string | null;
    };

export function mockStorage(input: MockBodyFields, mode: "create" | "patch"): MockStorage {
  const touched =
    input.body_kind !== undefined ||
    input.body !== undefined ||
    input.body_text !== undefined ||
    input.asset_id !== undefined;
  if (!touched) {
    if (mode === "create") {
      return { ok: false, message: "body or body_kind is required" };
    }
    return { ok: true, skip: true };
  }
  const kind: BodyKind = input.body_kind ?? "json";
  if (kind === "json") {
    if (input.body === undefined) {
      return { ok: false, message: "body is required" };
    }
    if (input.body_text !== undefined) {
      return { ok: false, message: "body_text is only for xml and text" };
    }
    if (input.asset_id !== undefined) {
      return { ok: false, message: "asset_id is only for binary" };
    }
    return {
      ok: true,
      skip: false,
      body_kind: "json",
      body_text: JSON.stringify(input.body),
      asset_id: null,
    };
  }
  if (kind === "xml" || kind === "text") {
    if (input.body_text === undefined) {
      return { ok: false, message: "body_text is required" };
    }
    if (input.body !== undefined) {
      return { ok: false, message: "body is only for json" };
    }
    if (input.asset_id !== undefined) {
      return { ok: false, message: "asset_id is only for binary" };
    }
    return {
      ok: true,
      skip: false,
      body_kind: kind,
      body_text: input.body_text,
      asset_id: null,
    };
  }
  if (kind === "empty") {
    if (
      input.body !== undefined ||
      input.body_text !== undefined ||
      input.asset_id !== undefined
    ) {
      return { ok: false, message: "empty responses have no body" };
    }
    return { ok: true, skip: false, body_kind: "empty", body_text: null, asset_id: null };
  }
  if (input.asset_id === undefined) {
    return { ok: false, message: "asset_id is required" };
  }
  if (input.body !== undefined || input.body_text !== undefined) {
    return { ok: false, message: "binary responses use asset_id" };
  }
  return {
    ok: true,
    skip: false,
    body_kind: "binary",
    body_text: null,
    asset_id: input.asset_id,
  };
}
