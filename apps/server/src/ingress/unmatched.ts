import Fastify from "fastify";
import { unmatchedMockBody } from "@mockrathon/shared";

export function createIngress(logger = false) {
  const app = Fastify({ logger });
  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).header("X-Mockrathon-Matched", "no").send(unmatchedMockBody);
  });
  return app;
}
