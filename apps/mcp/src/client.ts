export type MockrathonClientOptions = {
  controlUrl: string;
  ingressUrl: string;
  apiKey?: string;
};

export class MockrathonApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, message?: string) {
    super(message ?? `Mockrathon API error (${status}): ${typeof body === "string" ? body : JSON.stringify(body)}`);
    this.name = "MockrathonApiError";
    this.status = status;
    this.body = body;
  }
}

export type TestMockRequestInput = {
  projectSlug: string;
  method: string;
  path: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
};

export type TestMockRequestResult = {
  url: string;
  status: number;
  status_text: string;
  matched: string | null;
  script_error: string | null;
  headers: Record<string, string>;
  body: unknown;
};

export class MockrathonClient {
  private readonly controlUrl: string;
  private readonly ingressUrl: string;
  private readonly apiKey?: string;

  constructor(options: MockrathonClientOptions) {
    this.controlUrl = options.controlUrl.replace(/\/+$/, "");
    this.ingressUrl = options.ingressUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey && options.apiKey.length > 0 ? options.apiKey : undefined;
  }

  async healthCheck(): Promise<{ health: unknown; runtime: unknown }> {
    const [health, runtime] = await Promise.all([
      this.controlRequest("GET", "/health"),
      this.controlRequest("GET", "/api/runtime"),
    ]);
    return { health, runtime };
  }

  async listProjects(): Promise<unknown> {
    return this.controlRequest("GET", "/api/projects");
  }

  async createProject(input: {
    name: string;
    slug: string;
    description?: string | null;
    settings?: Record<string, unknown>;
  }): Promise<unknown> {
    return this.controlRequest("POST", "/api/projects", input);
  }

  async getProject(projectId: string): Promise<unknown> {
    return this.controlRequest("GET", `/api/projects/${encodeURIComponent(projectId)}`);
  }

  async listMocks(projectId: string): Promise<unknown> {
    return this.controlRequest("GET", `/api/projects/${encodeURIComponent(projectId)}/mocks`);
  }

  async getMock(projectId: string, mockId: string): Promise<unknown> {
    return this.controlRequest(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/mocks/${encodeURIComponent(mockId)}`,
    );
  }

  async createMock(projectId: string, input: Record<string, unknown>): Promise<unknown> {
    return this.controlRequest(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/mocks`,
      input,
    );
  }

  async updateMock(
    projectId: string,
    mockId: string,
    input: Record<string, unknown>,
  ): Promise<unknown> {
    return this.controlRequest(
      "PATCH",
      `/api/projects/${encodeURIComponent(projectId)}/mocks/${encodeURIComponent(mockId)}`,
      input,
    );
  }

  async deleteMock(projectId: string, mockId: string): Promise<{ deleted: true; mock_id: string }> {
    await this.controlRequest(
      "DELETE",
      `/api/projects/${encodeURIComponent(projectId)}/mocks/${encodeURIComponent(mockId)}`,
    );
    return { deleted: true, mock_id: mockId };
  }

  async importOpenApi(
    projectId: string,
    document: string | Record<string, unknown>,
  ): Promise<unknown> {
    const url = `${this.controlUrl}/api/projects/${encodeURIComponent(projectId)}/import/openapi`;
    const headers: Record<string, string> = {};
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    let body: string;
    if (typeof document === "string") {
      headers["content-type"] = "application/yaml";
      body = document;
    } else {
      headers["content-type"] = "application/json";
      body = JSON.stringify(document);
    }
    const response = await fetch(url, { method: "POST", headers, body });
    const parsed = await parseResponseBody(response);
    if (!response.ok) {
      throw new MockrathonApiError(response.status, parsed);
    }
    return parsed;
  }

  async listRequestLogs(
    projectId: string,
    options?: { limit?: number; cursor?: string },
  ): Promise<unknown> {
    const params = new URLSearchParams();
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    if (options?.cursor !== undefined) {
      params.set("cursor", options.cursor);
    }
    const qs = params.toString();
    const suffix = qs.length > 0 ? `?${qs}` : "";
    return this.controlRequest(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/request-logs${suffix}`,
    );
  }

  async testMockRequest(input: TestMockRequestInput): Promise<TestMockRequestResult> {
    const normalizedPath = input.path.startsWith("/") ? input.path : `/${input.path}`;
    const url = new URL(
      `${this.ingressUrl}/p/${encodeURIComponent(input.projectSlug)}${normalizedPath}`,
    );
    if (input.query) {
      for (const [key, value] of Object.entries(input.query)) {
        url.searchParams.set(key, value);
      }
    }
    const headers: Record<string, string> = { ...(input.headers ?? {}) };
    const method = input.method.toUpperCase();
    let body: string | undefined;
    if (input.body !== undefined && method !== "GET" && method !== "HEAD") {
      if (typeof input.body === "string") {
        body = input.body;
      } else {
        body = JSON.stringify(input.body);
        if (!hasHeaderCaseInsensitive(headers, "content-type")) {
          headers["content-type"] = "application/json";
        }
      }
    }
    const response = await fetch(url, { method, headers, body });
    const parsedBody = await parseResponseBody(response);
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    return {
      url: url.toString(),
      status: response.status,
      status_text: response.statusText,
      matched: response.headers.get("x-mockrathon-matched"),
      script_error: response.headers.get("x-mockrathon-script-error"),
      headers: responseHeaders,
      body: parsedBody,
    };
  }

  private async controlRequest(method: string, path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    let payload: string | undefined;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const response = await fetch(`${this.controlUrl}${path}`, {
      method,
      headers,
      body: payload,
    });
    const parsed = await parseResponseBody(response);
    if (!response.ok) {
      throw new MockrathonApiError(response.status, parsed);
    }
    return parsed;
  }
}

async function parseResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }
  const text = await response.text();
  if (text.length === 0) {
    return null;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json") || contentType.includes("+json")) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

function hasHeaderCaseInsensitive(headers: Record<string, string>, target: string): boolean {
  const lower = target.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}
