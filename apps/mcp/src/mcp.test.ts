import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MockrathonClient } from "./client.js";
import { createMcpHttpServer } from "./http.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const MOCK_ID = "22222222-2222-4222-8222-222222222222";

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function createStubBackends() {
  const controlRequests: { method: string; url: string; auth?: string; contentType?: string; body: string }[] = [];
  const logs: unknown[] = [];

  const control = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = req.url ?? "/";
    controlRequests.push({
      method: req.method ?? "GET",
      url,
      auth: req.headers.authorization,
      contentType: req.headers["content-type"],
      body,
    });

    const send = (status: number, payload: unknown) => {
      const text = payload === null ? "" : JSON.stringify(payload);
      res.writeHead(status, { "content-type": "application/json" });
      res.end(text);
    };

    if (req.method === "GET" && url === "/health") {
      return send(200, { status: "ok" });
    }
    if (req.method === "GET" && url === "/api/runtime") {
      return send(200, { ingress_origin: "http://127.0.0.1:8080" });
    }
    if (req.headers.authorization !== "Bearer mr_test_key") {
      return send(401, { error: "unauthorized" });
    }
    if (req.method === "GET" && url === "/api/projects") {
      return send(200, [{ id: PROJECT_ID, name: "Demo", slug: "demo" }]);
    }
    if (req.method === "POST" && url === "/api/projects") {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      return send(201, { id: PROJECT_ID, ...parsed });
    }
    if (req.method === "GET" && url === `/api/projects/${PROJECT_ID}`) {
      return send(200, { id: PROJECT_ID, name: "Demo", slug: "demo" });
    }
    if (req.method === "GET" && url === `/api/projects/${PROJECT_ID}/mocks`) {
      return send(200, [{ id: MOCK_ID, name: "Get Order", method: "GET", path_template: "/orders/:id" }]);
    }
    if (req.method === "POST" && url === `/api/projects/${PROJECT_ID}/mocks`) {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      return send(201, { id: MOCK_ID, project_id: PROJECT_ID, ...parsed });
    }
    if (req.method === "GET" && url === `/api/projects/${PROJECT_ID}/mocks/${MOCK_ID}`) {
      return send(200, { id: MOCK_ID, project_id: PROJECT_ID, name: "Get Order" });
    }
    if (req.method === "PATCH" && url === `/api/projects/${PROJECT_ID}/mocks/${MOCK_ID}`) {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      return send(200, { id: MOCK_ID, project_id: PROJECT_ID, ...parsed });
    }
    if (req.method === "DELETE" && url === `/api/projects/${PROJECT_ID}/mocks/${MOCK_ID}`) {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "POST" && url === `/api/projects/${PROJECT_ID}/import/openapi`) {
      return send(201, { created: 1, skipped: [], content_type: req.headers["content-type"] });
    }
    if (req.method === "GET" && url.startsWith(`/api/projects/${PROJECT_ID}/request-logs`)) {
      return send(200, { items: logs, next_cursor: null });
    }
    return send(404, { error: "not_found" });
  });

  const ingress = createServer(async (req, res) => {
    const body = await readBody(req);
    logs.push({
      method: req.method,
      path: req.url,
      matched_mock_id: MOCK_ID,
      body,
    });
    res.writeHead(200, {
      "content-type": "application/json",
      "x-mockrathon-matched": "yes",
    });
    res.end(JSON.stringify({ ok: true, url: req.url, header: req.headers["x-test"] ?? null }));
  });

  return { control, ingress, controlRequests, logs };
}

test("MCP HTTP server enforces health, auth, origin, and executes all tools", async () => {
  const stubs = createStubBackends();
  const controlUrl = await listen(stubs.control);
  const ingressUrl = await listen(stubs.ingress);

  const client = new MockrathonClient({
    controlUrl,
    ingressUrl,
    apiKey: "mr_test_key",
  });
  const mcpHttp = createMcpHttpServer({
    client,
    authToken: "test-mcp-secret",
  });
  const mcpOrigin = await listen(mcpHttp);

  try {
    // 1. Health endpoint without auth
    const health = await fetch(`${mcpOrigin}/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    // 2. Auth gate
    const unauth = await fetch(`${mcpOrigin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(unauth.status, 401);

    const wrongToken = await fetch(`${mcpOrigin}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer wrong-token",
      },
      body: "{}",
    });
    assert.equal(wrongToken.status, 401);

    // 3. Origin check
    const badOrigin = await fetch(`${mcpOrigin}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-mcp-secret",
        origin: "https://evil.example",
      },
      body: "{}",
    });
    assert.equal(badOrigin.status, 403);

    // 4. Unknown path
    const notFound = await fetch(`${mcpOrigin}/other`);
    assert.equal(notFound.status, 404);

    // 5. Authenticated MCP client handshake & tools/list
    const mcpClient = new Client({ name: "test-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${mcpOrigin}/mcp`), {
      requestInit: {
        headers: {
          authorization: "Bearer test-mcp-secret",
        },
      },
    });
    await mcpClient.connect(transport);

    try {
      const { tools } = await mcpClient.listTools();
      const names = tools.map((t) => t.name).sort();
      assert.deepEqual(names, [
        "create_mock",
        "create_project",
        "delete_mock",
        "get_mock",
        "get_project",
        "health_check",
        "import_openapi",
        "list_mocks",
        "list_projects",
        "list_request_logs",
        "test_mock_request",
        "update_mock",
      ]);

      const healthTool = await mcpClient.callTool({ name: "health_check", arguments: {} });
      assert.equal(healthTool.isError, undefined);
      const healthText = (healthTool.content as { type: string; text: string }[])[0].text;
      assert.deepEqual(JSON.parse(healthText), {
        health: { status: "ok" },
        runtime: { ingress_origin: "http://127.0.0.1:8080" },
      });

      const projectsTool = await mcpClient.callTool({ name: "list_projects", arguments: {} });
      assert.equal(projectsTool.isError, undefined);

      const createdProject = await mcpClient.callTool({
        name: "create_project",
        arguments: { name: "Demo", slug: "demo" },
      });
      assert.equal(createdProject.isError, undefined);

      const gotProject = await mcpClient.callTool({
        name: "get_project",
        arguments: { project_id: PROJECT_ID },
      });
      assert.equal(gotProject.isError, undefined);

      const createdMock = await mcpClient.callTool({
        name: "create_mock",
        arguments: {
          project_id: PROJECT_ID,
          name: "Get Order",
          method: "GET",
          path_template: "/orders/:id",
          body_kind: "json",
          body: { ok: true },
        },
      });
      assert.equal(createdMock.isError, undefined);

      const listedMocks = await mcpClient.callTool({
        name: "list_mocks",
        arguments: { project_id: PROJECT_ID },
      });
      assert.equal(listedMocks.isError, undefined);

      const gotMock = await mcpClient.callTool({
        name: "get_mock",
        arguments: { project_id: PROJECT_ID, mock_id: MOCK_ID },
      });
      assert.equal(gotMock.isError, undefined);

      const updatedMock = await mcpClient.callTool({
        name: "update_mock",
        arguments: { project_id: PROJECT_ID, mock_id: MOCK_ID, response_status: 201 },
      });
      assert.equal(updatedMock.isError, undefined);

      const importedYaml = await mcpClient.callTool({
        name: "import_openapi",
        arguments: { project_id: PROJECT_ID, document: "openapi: 3.0.0\npaths: {}\n" },
      });
      assert.equal(importedYaml.isError, undefined);
      const importedText = (importedYaml.content as { type: string; text: string }[])[0].text;
      assert.equal(JSON.parse(importedText).content_type, "application/yaml");

      const tested = await mcpClient.callTool({
        name: "test_mock_request",
        arguments: {
          project_slug: "demo",
          method: "GET",
          path: "/orders/42",
          headers: { "x-test": "hello" },
          query: { expand: "items" },
        },
      });
      assert.equal(tested.isError, undefined);
      const testedJson = JSON.parse((tested.content as { type: string; text: string }[])[0].text);
      assert.equal(testedJson.status, 200);
      assert.equal(testedJson.matched, "yes");
      assert.equal(testedJson.body.url, "/p/demo/orders/42?expand=items");
      assert.equal(testedJson.body.header, "hello");

      const logsTool = await mcpClient.callTool({
        name: "list_request_logs",
        arguments: { project_id: PROJECT_ID, limit: 10 },
      });
      assert.equal(logsTool.isError, undefined);
      const logsJson = JSON.parse((logsTool.content as { type: string; text: string }[])[0].text);
      assert.equal(logsJson.items.length, 1);

      const deleted = await mcpClient.callTool({
        name: "delete_mock",
        arguments: { project_id: PROJECT_ID, mock_id: MOCK_ID },
      });
      assert.equal(deleted.isError, undefined);

      // Error propagation returns isError: true
      const missingProject = await mcpClient.callTool({
        name: "get_project",
        arguments: { project_id: "99999999-9999-4999-8999-999999999999" },
      });
      assert.equal(missingProject.isError, true);
    } finally {
      await transport.close();
      await mcpClient.close();
    }
  } finally {
    await new Promise<void>((resolve) => mcpHttp.close(() => resolve()));
    await new Promise<void>((resolve) => stubs.control.close(() => resolve()));
    await new Promise<void>((resolve) => stubs.ingress.close(() => resolve()));
  }
});
