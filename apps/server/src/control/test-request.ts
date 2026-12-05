import { getProject, type AppDatabase } from "@mockrathon/db";
import { parseUuid, sampleRequestSchema } from "@mockrathon/shared";
import type { FastifyInstance } from "fastify";
import { INTERNAL_SAMPLE_HEADER, internalSampleToken } from "../internal-sample.js";
import { invalid, missing, readJson } from "./resources.js";

const SKIPPED_HEADERS = new Set(["connection", "content-length", "host", "transfer-encoding"]);

export function registerTestRequestRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  ingressUrl: string,
): void {
  const base = ingressUrl.replace(/\/+$/, "");
  app.post<{ Params: { projectId: string } }>(
    "/api/projects/:projectId/test-request",
    async (request, reply) => {
      const id = parseUuid(request.params.projectId);
      const project = id === undefined ? undefined : await getProject(db.orm, id);
      if (project === undefined) {
        return missing(reply);
      }
      const input = readJson(sampleRequestSchema, request.body);
      if (!input.ok) {
        return invalid(reply, input.message);
      }

      const query = input.data.query.startsWith("?") ? input.data.query.slice(1) : input.data.query;
      const suffix = query === "" ? "" : `?${query}`;
      const target = `${base}/p/${encodeURIComponent(project.slug)}${input.data.path}${suffix}`;
      const headers = new Headers();
      for (const row of input.data.headers) {
        if (!SKIPPED_HEADERS.has(row.name.toLowerCase())) {
          headers.set(row.name, row.value);
        }
      }
      headers.set(INTERNAL_SAMPLE_HEADER, internalSampleToken());
      const started = performance.now();
      try {
        const response = await fetch(target, {
          method: input.data.method,
          headers,
          body: input.data.method === "GET" || input.data.method === "HEAD" ? undefined : input.data.body,
          signal: AbortSignal.timeout(65_000),
        });
        return {
          status: response.status,
          ms: Math.round(performance.now() - started),
          matched: response.headers.get("x-mockrathon-matched") === "yes",
          mock_id: response.headers.get("x-mockrathon-mock-id"),
          content_type: response.headers.get("content-type"),
          body_text: await response.text(),
        };
      } catch {
        return reply
          .code(502)
          .send({ error: "ingress_unreachable", message: "The mock server did not answer." });
      }
    },
  );
}
