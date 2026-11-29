import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { MockrathonClient } from "./client.js";

const headerItemSchema = z.object({
  name: z.string().min(1),
  value: z.string(),
});

const fieldPredicateSchema = z.object({
  name: z.string().min(1),
  op: z.enum(["eq", "contains", "exists", "absent"]),
  value: z.string().optional(),
});

const matchBodySchema = z.union([
  z.object({
    type: z.literal("json"),
    match: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal("raw"),
    match: z.string(),
  }),
]);

export function createMockrathonMcpServer(client: MockrathonClient): McpServer {
  const server = new McpServer({
    name: "mockrathon-mcp",
    version: "0.1.0",
  });

  server.registerTool(
    "health_check",
    {
      description: "Check Mockrathon Control API health and runtime configuration.",
    },
    async () => runTool(() => client.healthCheck()),
  );

  server.registerTool(
    "list_projects",
    {
      description: "List all Mockrathon projects visible to the configured API key.",
    },
    async () => runTool(() => client.listProjects()),
  );

  server.registerTool(
    "create_project",
    {
      description: "Create a new Mockrathon project.",
      inputSchema: {
        name: z.string().min(1).describe("Display name of the project"),
        slug: z.string().min(1).describe("URL slug (lowercase alphanumeric and hyphens)"),
        description: z.string().nullable().optional().describe("Optional project description"),
        settings: z.record(z.string(), z.unknown()).optional().describe("Optional project settings"),
      },
    },
    async (args) => runTool(() => client.createProject(args)),
  );

  server.registerTool(
    "get_project",
    {
      description: "Get a Mockrathon project by UUID.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
      },
    },
    async ({ project_id }) => runTool(() => client.getProject(project_id)),
  );

  server.registerTool(
    "list_mocks",
    {
      description: "List all mock endpoints in a Mockrathon project.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
      },
    },
    async ({ project_id }) => runTool(() => client.listMocks(project_id)),
  );

  server.registerTool(
    "get_mock",
    {
      description: "Get a single mock endpoint by project UUID and mock UUID.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
        mock_id: z.string().uuid().describe("Mock UUID"),
      },
    },
    async ({ project_id, mock_id }) => runTool(() => client.getMock(project_id, mock_id)),
  );

  server.registerTool(
    "create_mock",
    {
      description:
        "Create a mock endpoint in a Mockrathon project. Supports static responses (json/xml/text/empty) and isolated-vm script responses (response_mode: 'script' with script_source defining function handle(req)).",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
        name: z.string().min(1).describe("Mock endpoint name"),
        description: z.string().max(4000).nullable().optional().describe("Builder-only case description"),
        method: z
          .enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "*"])
          .describe("HTTP method"),
        path_template: z
          .string()
          .min(1)
          .describe("Path template starting with /, e.g. /orders/:id or /users/*"),
        priority: z.number().int().optional().describe("Matching priority (default 0)"),
        delay_ms: z.number().int().min(0).max(60000).optional().describe("Artificial delay in ms"),
        response_status: z.number().int().min(100).max(599).optional().describe("HTTP status code"),
        response_headers: z.array(headerItemSchema).optional().describe("Response headers"),
        enabled: z.boolean().optional().describe("Whether the endpoint is active"),
        case_enabled: z.boolean().optional().describe("Whether this case can match"),
        response_mode: z
          .enum(["static", "script"])
          .optional()
          .describe("'static' (default) or 'script'"),
        script_source: z
          .string()
          .optional()
          .describe("JavaScript source defining function handle(req) when response_mode is 'script'"),
        body_kind: z
          .enum(["empty", "json", "xml", "text"])
          .optional()
          .describe("Static body kind"),
        body: z.unknown().optional().describe("JSON response body when body_kind is 'json'"),
        body_text: z.string().optional().describe("Text/XML response body"),
        folder_id: z.string().uuid().nullable().optional().describe("Optional folder UUID"),
        match_query: z.array(fieldPredicateSchema).optional().describe("Query param match predicates"),
        match_headers: z.array(fieldPredicateSchema).optional().describe("Header match predicates"),
        match_body: matchBodySchema.nullable().optional().describe("Request body matcher"),
        auth_mode: z.enum(["inherit", "profile"]).optional(),
        auth_profile_id: z.string().uuid().nullable().optional(),
      },
    },
    async ({ project_id, ...payload }) => runTool(() => client.createMock(project_id, payload)),
  );

  server.registerTool(
    "update_mock",
    {
      description: "Update an existing mock endpoint by project UUID and mock UUID.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
        mock_id: z.string().uuid().describe("Mock UUID"),
        name: z.string().min(1).optional(),
        description: z.string().max(4000).nullable().optional(),
        method: z
          .enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "*"])
          .optional(),
        path_template: z.string().min(1).optional(),
        priority: z.number().int().optional(),
        delay_ms: z.number().int().min(0).max(60000).optional(),
        response_status: z.number().int().min(100).max(599).optional(),
        response_headers: z.array(headerItemSchema).optional(),
        enabled: z.boolean().optional(),
        case_enabled: z.boolean().optional(),
        response_mode: z.enum(["static", "script"]).optional(),
        script_source: z.string().nullable().optional(),
        body_kind: z.enum(["empty", "json", "xml", "text"]).optional(),
        body: z.unknown().optional(),
        body_text: z.string().optional(),
        folder_id: z.string().uuid().nullable().optional(),
        match_query: z.array(fieldPredicateSchema).optional(),
        match_headers: z.array(fieldPredicateSchema).optional(),
        match_body: matchBodySchema.nullable().optional(),
        auth_mode: z.enum(["inherit", "profile"]).optional(),
        auth_profile_id: z.string().uuid().nullable().optional(),
      },
    },
    async ({ project_id, mock_id, ...payload }) =>
      runTool(() => client.updateMock(project_id, mock_id, payload)),
  );

  server.registerTool(
    "delete_mock",
    {
      description: "Delete a mock endpoint from a Mockrathon project.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
        mock_id: z.string().uuid().describe("Mock UUID"),
      },
    },
    async ({ project_id, mock_id }) => runTool(() => client.deleteMock(project_id, mock_id)),
  );

  server.registerTool(
    "import_openapi",
    {
      description:
        "Import an OpenAPI 3.x specification (JSON object or YAML string) into a Mockrathon project.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
        document: z
          .union([z.string().min(1), z.record(z.string(), z.unknown())])
          .describe("OpenAPI 3.x document as a YAML string or JSON object"),
      },
    },
    async ({ project_id, document }) => runTool(() => client.importOpenApi(project_id, document)),
  );

  server.registerTool(
    "list_request_logs",
    {
      description:
        "List recent Ingress request logs for a project, including matched mock and script errors.",
      inputSchema: {
        project_id: z.string().uuid().describe("Project UUID"),
        limit: z.number().int().min(1).max(100).optional().describe("Max items to return (1-100)"),
        cursor: z.string().optional().describe("Pagination cursor from previous response"),
      },
    },
    async ({ project_id, limit, cursor }) =>
      runTool(() => client.listRequestLogs(project_id, { limit, cursor })),
  );

  server.registerTool(
    "test_mock_request",
    {
      description:
        "Send a live HTTP request to Mockrathon Ingress (/p/<project_slug><path>) and return status, X-Mockrathon-Matched, X-Mockrathon-Script-Error, headers, and body.",
      inputSchema: {
        project_slug: z.string().min(1).describe("Project slug"),
        method: z.string().min(1).describe("HTTP method (e.g. GET, POST)"),
        path: z.string().min(1).describe("Request path starting with /, e.g. /orders/42"),
        headers: z.record(z.string(), z.string()).optional().describe("Optional request headers"),
        query: z.record(z.string(), z.string()).optional().describe("Optional query parameters"),
        body: z.unknown().optional().describe("Optional request body (string or JSON)"),
      },
    },
    async ({ project_slug, method, path, headers, query, body }) =>
      runTool(() =>
        client.testMockRequest({
          projectSlug: project_slug,
          method,
          path,
          headers,
          query,
          body,
        }),
      ),
  );

  return server;
}

async function runTool(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await fn();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: message,
        },
      ],
    };
  }
}
