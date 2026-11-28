import { EventEmitter } from "node:events";
import type { RequestLogsTable } from "@mockrathon/db";

export type RequestLogEvent = {
  id: string;
  project_id: string;
  mock_id: string | null;
  received_at: number;
  method: string;
  path: string;
  query: unknown;
  headers: unknown;
  body_preview: string | null;
  body_truncated: boolean;
  auth_result: string;
  matched: boolean;
  response_status: number | null;
  duration_ms: number;
  script_error: string | null;
};

const bus = new EventEmitter();
bus.setMaxListeners(0);

export function publishTraffic(projectId: string, event: RequestLogEvent): void {
  bus.emit(projectId, event);
}

export function subscribeTraffic(
  projectId: string,
  listener: (event: RequestLogEvent) => void,
): () => void {
  bus.on(projectId, listener);
  return () => {
    bus.off(projectId, listener);
  };
}

export function toRequestLog(row: RequestLogsTable): RequestLogEvent {
  return {
    id: row.id,
    project_id: row.project_id,
    mock_id: row.mock_id,
    received_at: row.received_at,
    method: row.method,
    path: row.path,
    query: parseJson(row.query_json, null),
    headers: parseJson(row.headers_json, {}),
    body_preview: row.body_preview,
    body_truncated: row.body_truncated === 1,
    auth_result: row.auth_result,
    matched: row.matched === 1,
    response_status: row.response_status,
    duration_ms: row.duration_ms,
    script_error: row.script_error,
  };
}

function parseJson(text: string | null, fallback: unknown): unknown {
  if (text === null) {
    return fallback;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fallback;
  }
}
