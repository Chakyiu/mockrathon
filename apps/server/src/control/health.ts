import Fastify from "fastify";

type Pingable = {
  exec(sql: string): unknown;
};

export function createControl(db: Pingable, logger = false) {
  const app = Fastify({ logger });
  app.get("/health", async () => {
    db.exec("SELECT 1");
    return { status: "ok" };
  });
  return app;
}
