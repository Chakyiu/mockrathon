import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import { getAsset, getProjectBySlug, listMatchCandidates, type AppDatabase } from "@mockrathon/db";
import { loadInstallSettings } from "../control/install-settings.js";
import {
  DEFAULT_MAX_MATCH_BODY_BYTES,
  HARD_MAX_MATCH_BODY_BYTES,
  unmatchedMockBody,
  type ResponseHeader,
} from "@mockrathon/shared";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { startSandbox, type Sandbox } from "../sandbox/client.js";
import { scriptLimits } from "../sandbox/limits.js";
import { shapeScriptResult } from "../sandbox/result.js";
import { assetFile, resolveRuntime, type RuntimeOptions } from "../runtime.js";
import { claimInternalSample } from "../internal-sample.js";
import { checkMockAuth, type AuthDecision } from "./auth.js";
import { noteScriptError, openRequestLog, persistRequestLog, type LoggedBody } from "./log.js";
import { bagOf, parseIngressPath, pathParams, pickMock } from "./match.js";
import { handleOauth } from "./oauth.js";

const MAX_DELAY_MS = 60_000;
const METHODS = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"] as const;

export function createIngress(db: AppDatabase, loggerOrOptions: boolean | RuntimeOptions = false) {
  const { logger, dataDir } = resolveRuntime(loggerOrOptions);
  const sandbox = startSandbox();
  const app = Fastify({ logger, bodyLimit: HARD_MAX_MATCH_BODY_BYTES });
  app.addHook("onClose", async () => {
    await sandbox.stop();
  });
  app.addHook("onSend", async (request, reply, payload) => {
    await persistRequestLog(db.orm, request, reply.statusCode);
    return payload;
  });
  // shortcut: bodies above the 5 MiB hard cap are rejected with 413 before a log row can be written.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    "*",
    { parseAs: "buffer", bodyLimit: HARD_MAX_MATCH_BODY_BYTES },
    (_request, rawBody, done) => {
      const bytes = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody);
      void loadInstallSettings(db)
        .then((settings) => {
          const cap = settings.max_match_body_bytes;
          const truncated = bytes.length > cap;
          done(null, {
            bytes: truncated ? bytes.subarray(0, cap) : bytes,
            truncated,
            byteLength: bytes.length,
          });
        })
        .catch(() => {
          const truncated = bytes.length > DEFAULT_MAX_MATCH_BODY_BYTES;
          done(null, {
            bytes: truncated ? bytes.subarray(0, DEFAULT_MAX_MATCH_BODY_BYTES) : bytes,
            truncated,
            byteLength: bytes.length,
          });
        });
    },
  );
  app.route({
    method: [...METHODS],
    url: "/*",
    handler: (request, reply) => handle(db, dataDir, sandbox, request, reply),
  });
  app.setNotFoundHandler((request, reply) => handle(db, dataDir, sandbox, request, reply));
  app.setErrorHandler((error: unknown, request, reply) => {
    cors(request, reply);
    const code =
      typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    if (code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return reply.code(413).send({ error: "body_too_large" });
    }
    return reply.send(error);
  });
  return app;
}

async function handle(
  db: AppDatabase,
  dataDir: string,
  sandbox: Sandbox,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  // The builder's try-it call runs in the browser on the control origin.
  cors(request, reply);
  if (
    request.method === "OPTIONS" &&
    request.headers["access-control-request-method"] !== undefined
  ) {
    return reply.code(204).send();
  }
  const sample = claimInternalSample(request);
  const clock = { started: performance.now(), receivedAt: Date.now() };
  const target = parseIngressPath(request.url);
  if (target === null) {
    return unmatched(reply);
  }
  const captured = capturedBody(request.body);
  if (isOauthPath(target.path)) {
    return handleOauth(db, request, reply, target.slug, target.path, captured, clock);
  }
  if (isReserved(target.path)) {
    return unmatched(reply);
  }
  const project = await getProjectBySlug(db.orm, target.slug);
  if (project === undefined) {
    return unmatched(reply);
  }
  const draft = sample
    ? undefined
    : openRequestLog(request, {
        ...clock,
        projectId: project.id,
        path: target.path,
        captured,
      });
  const truncated = captured?.truncated ?? false;
  const candidates = await listMatchCandidates(db.orm, project.id);
  const mock = pickMock(candidates, request.method, target.path, {
    query: bagOf(request.query),
    headers: bagOf(request.headers),
    bodyText: truncated ? "" : (captured?.bytes.toString("utf8") ?? ""),
    bodyTruncated: truncated,
  });
  if (mock === undefined) {
    return unmatched(reply);
  }
  const auth: AuthDecision = sample
    ? { ok: true }
    : await checkMockAuth(db, project.id, mock, request, captured?.bytes ?? Buffer.alloc(0));
  if (draft !== undefined) {
    draft.mockId = mock.id;
    draft.matched = 1;
    draft.authResult = auth.ok ? "ok" : auth.error;
    draft.redactHeaders = auth.secretHeaders ?? [];
    draft.redactQuery = auth.secretQuery ?? [];
  }
  if (!auth.ok) {
    return authRejected(reply, mock.id, auth);
  }
  if (mock.response_mode === "script") {
    return respondWithScript(db, sandbox, project, mock, request, target.path, captured, reply);
  }
  const headers = readHeaders(mock.response_headers_json);
  let contentType = defaultContentType(mock.body_kind);
  let streamPath: string | undefined;
  if (mock.body_kind === "binary") {
    if (mock.asset_id === null) {
      return missingAsset(reply, mock.id);
    }
    const asset = await getAsset(db.orm, project.id, mock.asset_id);
    const filePath = asset === undefined ? undefined : assetFile(dataDir, project.id, asset.id);
    if (asset === undefined || filePath === undefined || !(await exists(filePath))) {
      return missingAsset(reply, mock.id);
    }
    contentType = contentType ?? asset.content_type;
    streamPath = filePath;
  }
  for (const header of headers) {
    if (header.name.toLowerCase() === "content-type") {
      contentType = header.value;
      continue;
    }
    reply.header(header.name, header.value);
  }
  await sleep(Math.min(Math.max(mock.delay_ms, 0), MAX_DELAY_MS));
  reply
    .code(mock.response_status)
    .header("X-Mockrathon-Matched", "yes")
    .header("X-Mockrathon-Mock-Id", mock.id);
  if (contentType !== undefined) {
    reply.type(contentType);
  }
  if (streamPath !== undefined) {
    return reply.send(createReadStream(streamPath));
  }
  if (mock.body_kind === "empty") {
    return reply.send();
  }
  return reply.send(mock.body_text ?? (mock.body_kind === "json" ? "null" : ""));
}

async function respondWithScript(
  db: AppDatabase,
  sandbox: Sandbox,
  project: { id: string; slug: string; settings_json: string },
  mock: {
    id: string;
    name: string;
    path_template: string;
    script_source: string | null;
    response_status: number;
    response_headers_json: string;
    delay_ms: number;
  },
  request: FastifyRequest,
  requestPath: string,
  captured: LoggedBody | undefined,
  reply: FastifyReply,
) {
  const install = await loadInstallSettings(db).catch(() => undefined);
  const limits = scriptLimits(
    project.settings_json,
    install === undefined
      ? undefined
      : {
          timeoutDefault: install.script_timeout_ms_default,
          timeoutMax: install.script_timeout_ms_max,
          memoryDefault: install.script_memory_mb_default,
          memoryMax: install.script_memory_mb_max,
        },
  );
  const outcome = await sandbox.run({
    source: mock.script_source ?? "",
    timeoutMs: limits.timeoutMs,
    memoryMb: limits.memoryMb,
    request: scriptPayload(project, mock, request, requestPath, captured),
  });
  if (!outcome.ok) {
    noteScriptError(request, outcome.message);
    return scriptFailed(reply, mock.id);
  }
  const shaped = shapeScriptResult(outcome.value, {
    status: mock.response_status,
    headers: readHeaders(mock.response_headers_json),
  });
  if (!shaped.ok) {
    noteScriptError(request, shaped.message);
    return scriptFailed(reply, mock.id);
  }
  await sleep(Math.min(Math.max(mock.delay_ms, 0), MAX_DELAY_MS));
  reply
    .code(shaped.http.status)
    .header("X-Mockrathon-Matched", "yes")
    .header("X-Mockrathon-Mock-Id", mock.id);
  for (const header of shaped.http.headers) {
    reply.header(header.name, header.value);
  }
  if (shaped.http.contentType !== undefined) {
    reply.type(shaped.http.contentType);
  }
  if (shaped.http.body.length === 0) {
    return reply.send();
  }
  return reply.send(shaped.http.body);
}

function scriptPayload(
  project: { id: string; slug: string },
  mock: { id: string; name: string; path_template: string },
  request: FastifyRequest,
  requestPath: string,
  captured: LoggedBody | undefined,
): unknown {
  const truncated = captured?.truncated ?? false;
  const bodyText = captured?.bytes.toString("utf8") ?? "";
  let bodyJson: unknown = null;
  // A truncated body is not a complete document, so bodyJson stays null.
  if (!truncated && bodyText !== "") {
    try {
      bodyJson = JSON.parse(bodyText) as unknown;
    } catch {
      bodyJson = null;
    }
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(bagOf(request.headers))) {
    headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  }
  return {
    method: request.method,
    path: requestPath,
    params: pathParams(mock.path_template, requestPath),
    query: bagOf(request.query),
    headers,
    bodyText,
    bodyJson,
    bodyTruncated: truncated,
    project: { id: project.id, slug: project.slug },
    mock: { id: mock.id, name: mock.name },
  };
}

// The message stays on the request log. The HTTP body stays script_failed.
function scriptFailed(reply: FastifyReply, mockId: string) {
  return reply
    .code(500)
    .header("X-Mockrathon-Matched", "yes")
    .header("X-Mockrathon-Mock-Id", mockId)
    .header("X-Mockrathon-Script-Error", "1")
    .send({ error: "script_failed" });
}

function authRejected(
  reply: FastifyReply,
  mockId: string,
  decision: { status: number; error: string; challenge?: string },
) {
  reply
    .code(decision.status)
    .header("X-Mockrathon-Matched", "yes")
    .header("X-Mockrathon-Mock-Id", mockId);
  if (decision.challenge !== undefined) {
    reply.header("WWW-Authenticate", decision.challenge);
  }
  return reply.send({ error: decision.error });
}

function unmatched(reply: FastifyReply) {
  return reply
    .code(404)
    .header("X-Mockrathon-Matched", "no")
    .send(unmatchedMockBody);
}

function missingAsset(reply: FastifyReply, mockId: string) {
  return reply
    .code(500)
    .header("X-Mockrathon-Matched", "yes")
    .header("X-Mockrathon-Mock-Id", mockId)
    .send({ error: "asset_missing" });
}

function cors(request: FastifyRequest, reply: FastifyReply): void {
  const requested = request.headers["access-control-request-headers"];
  reply.header("Access-Control-Allow-Origin", "*");
  reply.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
  reply.header(
    "Access-Control-Allow-Headers",
    typeof requested === "string" && requested.length > 0 ? requested : "*",
  );
  reply.header(
    "Access-Control-Expose-Headers",
    "X-Mockrathon-Matched, X-Mockrathon-Mock-Id, X-Mockrathon-Script-Error",
  );
}

function defaultContentType(kind: string): string | undefined {
  if (kind === "json") {
    return "application/json";
  }
  if (kind === "xml") {
    return "application/xml";
  }
  if (kind === "text") {
    return "text/plain";
  }
  return undefined;
}

function isOauthPath(path: string): boolean {
  return path === "/.mockrathon/oauth/authorize" || path === "/.mockrathon/oauth/token";
}

function isReserved(path: string): boolean {
  return path === "/.mockrathon" || path.startsWith("/.mockrathon/");
}

function capturedBody(body: unknown): LoggedBody | undefined {
  if (typeof body !== "object" || body === null) {
    return undefined;
  }
  const record = body as { bytes?: unknown; truncated?: unknown; byteLength?: unknown };
  if (
    !Buffer.isBuffer(record.bytes) ||
    typeof record.truncated !== "boolean" ||
    typeof record.byteLength !== "number"
  ) {
    return undefined;
  }
  return { bytes: record.bytes, truncated: record.truncated, byteLength: record.byteLength };
}

function readHeaders(text: string): ResponseHeader[] {
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) {
      return [];
    }
    const headers: ResponseHeader[] = [];
    for (const item of value) {
      if (typeof item !== "object" || item === null) {
        continue;
      }
      const record = item as { name?: unknown; value?: unknown };
      if (typeof record.name === "string" && typeof record.value === "string") {
        headers.push({ name: record.name, value: record.value });
      }
    }
    return headers;
  } catch {
    return [];
  }
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return;
  }
  // setTimeout can fire slightly early.
  const end = performance.now() + ms;
  while (performance.now() < end) {
    await new Promise((resolve) => {
      setTimeout(resolve, Math.max(1, end - performance.now()));
    });
  }
}
