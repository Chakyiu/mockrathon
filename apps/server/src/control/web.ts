import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

export function registerWeb(app: FastifyInstance): void {
  const root = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "../../../web/dist");
  if (!existsSync(path.join(root, "index.html"))) {
    return;
  }
  void app.register(fastifyStatic, {
    root,
    setHeaders(res, filePath) {
      if (filePath.endsWith(`${path.sep}index.html`)) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  });
  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split("?")[0] ?? "/";
    if (
      (request.method !== "GET" && request.method !== "HEAD") ||
      pathname.startsWith("/api") ||
      pathname === "/health"
    ) {
      return reply.code(404).send({ error: "not_found" });
    }
    return reply.sendFile("index.html");
  });
}
