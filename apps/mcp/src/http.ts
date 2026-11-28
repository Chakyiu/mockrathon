import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { MockrathonClient } from "./client.js";
import { createMockrathonMcpServer } from "./server.js";

export type McpHttpServerOptions = {
  client: MockrathonClient;
  authToken?: string;
  allowedOrigins?: string[];
};

export function createMcpHttpServer(options: McpHttpServerOptions): Server {
  const token = options.authToken && options.authToken.length > 0 ? options.authToken : undefined;
  const allowedOrigins = (options.allowedOrigins ?? [])
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return createServer(async (req, res) => {
    const pathname = (req.url ?? "/").split("?")[0] ?? "/";

    if (pathname === "/healthz" && (req.method === "GET" || req.method === "HEAD")) {
      sendJson(res, 200, { status: "ok" });
      return;
    }

    if (pathname !== "/mcp") {
      sendJson(res, 404, { error: "not_found" });
      return;
    }

    if (!isAllowedOrigin(req.headers.origin, allowedOrigins)) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return;
    }

    if (token !== undefined && !isAuthorized(req.headers.authorization, token)) {
      sendJson(res, 401, { error: "unauthorized" });
      return;
    }

    if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }

    await handleMcpRequest(options.client, req, res);
  });
}

async function handleMcpRequest(
  client: MockrathonClient,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const server = createMockrathonMcpServer(client);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  const cleanup = () => {
    void transport.close();
    void server.close();
  };
  res.on("close", cleanup);

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (error) {
    if (!res.headersSent) {
      sendJson(res, 500, {
        error: "internal_error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function isAuthorized(header: string | undefined, expectedToken: string): boolean {
  if (!header) {
    return false;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) {
    return false;
  }
  const providedHash = createHash("sha256").update(match[1]).digest();
  const expectedHash = createHash("sha256").update(expectedToken).digest();
  return timingSafeEqual(providedHash, expectedHash);
}

function isAllowedOrigin(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (origin === undefined || origin === "") {
    return true;
  }
  if (allowedOrigins.length > 0) {
    return allowedOrigins.includes(origin);
  }
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}
