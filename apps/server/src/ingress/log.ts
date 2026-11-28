import { randomUUID } from "node:crypto";
import {
  appendRequestLog,
  requestLogPreviewChars,
  type AppDatabase,
  type RequestLogsTable,
} from "@mockrathon/db";
import type { FastifyRequest } from "fastify";
import { publishTraffic, toRequestLog } from "../traffic.js";
import { storedBody, storedHeaders, storedQuery, type LoggedBody } from "./redact.js";

export type { LoggedBody } from "./redact.js";

type Clock = { started: number; receivedAt: number };

export type RequestLogDraft = Clock & {
  redactHeaders: string[];
  redactQuery: string[];
  mockId: string | null;
  authResult: string;
  matched: number;
  scriptError: string | null;
};

type Draft = RequestLogDraft & {
  written: boolean;
  projectId: string;
  method: string;
  path: string;
  captured: LoggedBody | undefined;
};

const drafts = new WeakMap<FastifyRequest, Draft>();

export function openRequestLog(
  request: FastifyRequest,
  input: Clock & { projectId: string; path: string; captured: LoggedBody | undefined },
): RequestLogDraft {
  const draft: Draft = {
    written: false,
    started: input.started,
    receivedAt: input.receivedAt,
    projectId: input.projectId,
    method: request.method,
    path: input.path,
    redactHeaders: [],
    redactQuery: [],
    captured: input.captured,
    mockId: null,
    authResult: "unmatched",
    matched: 0,
    scriptError: null,
  };
  drafts.set(request, draft);
  return draft;
}

export function noteScriptError(request: FastifyRequest, message: string): void {
  const draft = drafts.get(request);
  if (draft === undefined) {
    return;
  }
  draft.scriptError = message.slice(0, 2000);
}

export async function persistRequestLog(
  db: AppDatabase["orm"],
  request: FastifyRequest,
  statusCode: number,
): Promise<void> {
  const draft = drafts.get(request);
  if (draft === undefined || draft.written) {
    return;
  }
  draft.written = true;
  try {
    const limit = await requestLogPreviewChars(db);
    const body = storedBody(
      draft.captured,
      contentType(request.headers),
      limit,
      draft.redactQuery,
    );
    const query = storedQuery(request.query, draft.redactQuery);
    const row: RequestLogsTable = {
      id: randomUUID(),
      project_id: draft.projectId,
      mock_id: draft.mockId,
      received_at: draft.receivedAt,
      method: draft.method,
      path: draft.path,
      query_json: query === null ? null : JSON.stringify(query),
      headers_json: JSON.stringify(storedHeaders(request.headers, draft.redactHeaders)),
      body_preview: body.preview,
      body_truncated: body.truncated,
      auth_result: draft.authResult,
      matched: draft.matched,
      response_status: statusCode,
      duration_ms: Math.max(0, Math.round(performance.now() - draft.started)),
      script_error: draft.scriptError,
    };
    await appendRequestLog(db, row);
    publishTraffic(draft.projectId, toRequestLog(row));
  } catch (error) {
    request.log.error({ err: error }, "request log failed");
  }
}

function contentType(headers: FastifyRequest["headers"]): string | undefined {
  const raw = headers["content-type"];
  if (typeof raw === "string") {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    return raw[0];
  }
  return undefined;
}
