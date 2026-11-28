#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { MockrathonClient } from "./client.js";
import { createMcpHttpServer } from "./http.js";
import { createMockrathonMcpServer } from "./server.js";

function readPort(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const port = Number(raw);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : fallback;
}

async function main(): Promise<void> {
  const useStdio = process.argv.includes("--stdio") || process.env.MCP_TRANSPORT === "stdio";

  const controlUrl = process.env.MOCKRATHON_CONTROL_URL || "http://127.0.0.1:8088";
  const ingressUrl = process.env.MOCKRATHON_INGRESS_URL || "http://127.0.0.1:8080";
  const apiKey = process.env.MOCKRATHON_API_KEY;

  const client = new MockrathonClient({ controlUrl, ingressUrl, apiKey });

  if (useStdio) {
    const server = createMockrathonMcpServer(client);
    const transport = new StdioServerTransport();
    await server.connect(transport);
    return;
  }

  const host = process.env.MCP_HOST || process.env.HOST || "127.0.0.1";
  const port = readPort(process.env.MCP_PORT || process.env.PORT, 8090);
  const authToken = process.env.MCP_AUTH_TOKEN;
  const allowedOrigins = process.env.MCP_ALLOWED_ORIGINS
    ? process.env.MCP_ALLOWED_ORIGINS.split(",")
    : undefined;

  if (!authToken) {
    console.error(
      "[mockrathon-mcp] WARNING: MCP_AUTH_TOKEN is unset; /mcp is running without Bearer authentication.",
    );
  }

  const httpServer = createMcpHttpServer({
    client,
    authToken,
    allowedOrigins,
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => {
      httpServer.off("error", reject);
      console.error(`[mockrathon-mcp] listening on http://${host}:${port}/mcp`);
      resolve();
    });
  });

  const shutdown = () => {
    httpServer.close(() => {
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error("[mockrathon-mcp] fatal:", error);
  process.exit(1);
});
