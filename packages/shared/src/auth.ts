import { z } from "zod";

export const AUTH_KINDS = [
  "none",
  "basic",
  "bearer",
  "jwt",
  "api_key",
  "oauth2",
  "digest",
  "custom_header",
  "signature",
] as const;

export type AuthKind = (typeof AUTH_KINDS)[number];

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const QUERY_NAME = /^[A-Za-z0-9._~-]+$/;
const SCOPE_NAME = /^[A-Za-z0-9._:-]+$/;

const statusShape = {
  unauthorized_status: z.number().int().min(400).max(599).optional(),
  forbidden_status: z.number().int().min(400).max(599).optional(),
};

const secretSchema = z.string().min(1).max(4096);
const credentialSchema = z.strictObject({
  username: z
    .string()
    .min(1)
    .max(256)
    .refine((value) => !/[\r\n\0]/.test(value), "invalid username"),
  password: z
    .string()
    .min(1)
    .max(1024)
    .refine((value) => !/[\r\n\0]/.test(value), "invalid password"),
});
const keyList = z.array(secretSchema).min(1).max(32);

const noneSchema = z.strictObject({ ...statusShape });
const basicSchema = z.strictObject({
  users: z.array(credentialSchema).min(1).max(32),
  ...statusShape,
});
const bearerSchema = z.strictObject({
  tokens: keyList,
  ...statusShape,
});
const jwtSchema = z.strictObject({
  secret: secretSchema,
  iss: z.string().min(1).max(256),
  aud: z.string().min(1).max(256),
  ttl_sec: z.number().int().min(1).max(86_400).default(3600),
  ...statusShape,
});
const apiKeyHeaderSchema = z.strictObject({
  in: z.literal("header"),
  name: z.string().trim().min(1).max(128).regex(HEADER_NAME),
  keys: keyList,
  ...statusShape,
});
const apiKeyQuerySchema = z.strictObject({
  in: z.literal("query"),
  name: z.string().trim().min(1).max(128).regex(QUERY_NAME),
  keys: keyList,
  ...statusShape,
});
const apiKeySchema = z.discriminatedUnion("in", [apiKeyHeaderSchema, apiKeyQuerySchema]);
const oauth2Schema = z.strictObject({
  secret: secretSchema,
  scopes: z.array(z.string().trim().min(1).max(128).regex(SCOPE_NAME)).min(1).max(32),
  auto_approve: z.boolean().default(true),
  ttl_sec: z.number().int().min(1).max(86_400).default(3600),
  ...statusShape,
});
const digestSchema = z.strictObject({
  realm: z
    .string()
    .min(1)
    .max(256)
    .default("Mockrathon")
    .refine((value) => !/["\\\r\n]/.test(value), "invalid realm"),
  users: z.array(credentialSchema).min(1).max(32),
  ...statusShape,
});
const customHeaderSchema = z.strictObject({
  headers: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(128).regex(HEADER_NAME),
        value: z.string().max(4096).refine((value) => !/[\r\n\0]/.test(value)),
      }),
    )
    .min(1)
    .max(20),
  ...statusShape,
});
const signatureSchema = z.strictObject({
  header: z.string().trim().min(1).max(128).regex(HEADER_NAME),
  secret: secretSchema,
  ...statusShape,
});

export type NoneConfig = z.infer<typeof noneSchema>;
export type BasicConfig = z.infer<typeof basicSchema>;
export type BearerConfig = z.infer<typeof bearerSchema>;
export type JwtConfig = z.infer<typeof jwtSchema>;
export type ApiKeyConfig = z.infer<typeof apiKeySchema>;
export type Oauth2Config = z.infer<typeof oauth2Schema>;
export type DigestConfig = z.infer<typeof digestSchema>;
export type CustomHeaderConfig = z.infer<typeof customHeaderSchema>;
export type SignatureConfig = z.infer<typeof signatureSchema>;

export type ParsedAuth =
  | { ok: true; kind: "none"; config: NoneConfig }
  | { ok: true; kind: "basic"; config: BasicConfig }
  | { ok: true; kind: "bearer"; config: BearerConfig }
  | { ok: true; kind: "jwt"; config: JwtConfig }
  | { ok: true; kind: "api_key"; config: ApiKeyConfig }
  | { ok: true; kind: "oauth2"; config: Oauth2Config }
  | { ok: true; kind: "digest"; config: DigestConfig }
  | { ok: true; kind: "custom_header"; config: CustomHeaderConfig }
  | { ok: true; kind: "signature"; config: SignatureConfig }
  | { ok: false; message: string };

export function parseAuthConfig(kind: string, config: unknown): ParsedAuth {
  switch (kind) {
    case "none":
      return parsed("none", noneSchema, config);
    case "basic":
      return parsed("basic", basicSchema, config);
    case "bearer":
      return parsed("bearer", bearerSchema, config);
    case "jwt":
      return parsed("jwt", jwtSchema, config);
    case "api_key":
      return parsed("api_key", apiKeySchema, config);
    case "oauth2":
      return parsed("oauth2", oauth2Schema, config);
    case "digest":
      return parsed("digest", digestSchema, config);
    case "custom_header":
      return parsed("custom_header", customHeaderSchema, config);
    case "signature":
      return parsed("signature", signatureSchema, config);
    default:
      return { ok: false, message: "unsupported auth kind" };
  }
}

function parsed<K extends AuthKind, T>(
  kind: K,
  schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } },
  config: unknown,
): { ok: true; kind: K; config: T } | { ok: false; message: string } {
  const result = schema.safeParse(config ?? {});
  if (!result.success) {
    return { ok: false, message: formatIssues(result.error.issues) };
  }
  const encoded = JSON.stringify(result.data);
  if (encoded.length > 16_384) {
    return { ok: false, message: "config too large" };
  }
  return { ok: true, kind, config: result.data };
}

function formatIssues(issues: { path: PropertyKey[]; message: string }[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join("; ");
}

function isRedirectUri(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.hash === "" &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

export const authProfileCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(AUTH_KINDS),
  mock_id: z.uuid().nullable().optional(),
  config: z.unknown().optional(),
});

export const authProfilePatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(AUTH_KINDS).optional(),
  config: z.unknown().optional(),
});

export const jwtMintSchema = z.strictObject({
  sub: z.string().trim().min(1).max(256).optional(),
  ttl_sec: z.number().int().min(1).max(86_400).optional(),
});

export const oauthClientCreateSchema = z.strictObject({
  client_id: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9._~-]+$/),
  redirect_uris: z
    .array(z.string().trim().min(1).max(2048).refine(isRedirectUri, "invalid redirect_uri"))
    .min(1)
    .max(10),
});

export type AuthProfileCreate = z.infer<typeof authProfileCreateSchema>;
export type AuthProfilePatch = z.infer<typeof authProfilePatchSchema>;
export type JwtMint = z.infer<typeof jwtMintSchema>;
export type OauthClientCreate = z.infer<typeof oauthClientCreateSchema>;
