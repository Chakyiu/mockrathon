import { getProjectBySlug, listMatchCandidates, type AppDatabase } from "@mockrathon/db";
import { unmatchedMockBody, type ResponseHeader } from "@mockrathon/shared";
import Fastify, { type FastifyReply } from "fastify";
import { parseIngressPath, pickMock } from "./match.js";

const MAX_DELAY_MS = 60_000;

export function createIngress(db: AppDatabase, logger = false) {
  const app = Fastify({ logger });
  // shortcut: predicates, non-JSON bodies, auth, and request logs are later milestones.
  app.setNotFoundHandler(async (request, reply) => {
    const target = parseIngressPath(request.url);
    if (target === null || isReserved(target.path)) {
      return unmatched(reply);
    }
    const project = await getProjectBySlug(db.orm, target.slug);
    if (project === undefined) {
      return unmatched(reply);
    }
    const candidates = await listMatchCandidates(db.orm, project.id);
    const mock = pickMock(candidates, request.method, target.path);
    if (mock === undefined) {
      return unmatched(reply);
    }
    const headers = readHeaders(mock.response_headers_json);
    const body = mock.body_text ?? "null";
    await sleep(Math.min(Math.max(mock.delay_ms, 0), MAX_DELAY_MS));
    let contentType = "application/json";
    for (const header of headers) {
      if (header.name.toLowerCase() === "content-type") {
        contentType = header.value;
        continue;
      }
      reply.header(header.name, header.value);
    }
    return reply
      .code(mock.response_status)
      .header("X-Mockrathon-Matched", "yes")
      .header("X-Mockrathon-Mock-Id", mock.id)
      .type(contentType)
      .send(body);
  });
  return app;
}

function unmatched(reply: FastifyReply) {
  return reply
    .code(404)
    .header("X-Mockrathon-Matched", "no")
    .send(unmatchedMockBody);
}

function isReserved(path: string): boolean {
  return path === "/.mockrathon" || path.startsWith("/.mockrathon/");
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
