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

const jsonBodySchema = z
  .json()
  .refine((value) => JSON.stringify(value).length <= 1_048_576, "body too large");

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

export const mockCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  method: methodSchema,
  path_template: z.string().refine(isPathTemplate, "invalid path_template"),
  priority: z.number().int().min(-1_000_000).max(1_000_000).default(0),
  delay_ms: z.number().int().min(0).max(60_000).default(0),
  response_status: z.number().int().min(100).max(599).default(200),
  response_headers: responseHeadersSchema.default([]),
  body: jsonBodySchema,
  enabled: z.boolean().default(true),
});

export const mockPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  method: methodSchema.optional(),
  path_template: z.string().refine(isPathTemplate, "invalid path_template").optional(),
  priority: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  delay_ms: z.number().int().min(0).max(60_000).optional(),
  response_status: z.number().int().min(100).max(599).optional(),
  response_headers: responseHeadersSchema.optional(),
  body: jsonBodySchema.optional(),
  enabled: z.boolean().optional(),
});

export function parseUuid(value: string): string | undefined {
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export type ProjectCreate = z.infer<typeof projectCreateSchema>;
export type ProjectPatch = z.infer<typeof projectPatchSchema>;
export type MockCreate = z.infer<typeof mockCreateSchema>;
export type MockPatch = z.infer<typeof mockPatchSchema>;
export type ResponseHeader = z.infer<typeof headerSchema>;
