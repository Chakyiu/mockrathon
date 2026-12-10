import type { AssetRef, Folder, Profile, ServerMock } from "./model";

export class ApiError extends Error {
  status: number;
  error: string;
  setupRequired: boolean;

  constructor(message: string, status: number, error = "error", setupRequired = false) {
    super(message);
    this.status = status;
    this.error = error;
    this.setupRequired = setupRequired;
  }
}

export type Project = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  settings: Record<string, unknown>;
  created_at: number;
  updated_at: number;
};

export type Role = "owner" | "admin" | "editor" | "viewer";

export type Me = {
  id: string;
  email: string;
  display_name: string;
  is_system_admin: boolean;
  memberships: { project_id: string; role: Role }[];
};

export type Person = {
  id: string;
  email: string;
  display_name: string;
  is_system_admin: boolean;
  disabled: boolean;
  created_at: number;
  memberships: { project_id: string; role: string }[];
};

export type Member = {
  user_id: string;
  email: string;
  display_name: string;
  role: string;
  disabled: boolean;
};

export type ManagementKey = {
  id: string;
  user_id: string;
  project_id: string | null;
  name: string;
  key_prefix: string;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

export type InstallSettings = {
  script_timeout_ms_default: number;
  script_timeout_ms_max: number;
  script_memory_mb_default: number;
  script_memory_mb_max: number;
  request_log_retention_days: number;
  request_log_preview_chars: number;
  max_match_body_bytes: number;
  max_asset_bytes: number;
};

export type Runtime = { ingress_origin: string; install_settings: InstallSettings };

export type TestRequestInput = {
  method: string;
  path: string;
  query: string;
  headers: { name: string; value: string }[];
  body: string;
};

export type TestRequestResult = {
  status: number;
  ms: number;
  matched: boolean;
  mock_id: string | null;
  content_type: string | null;
  body_text: string;
};

export type OpenApiImport = {
  created: { id: string; method: string; path_template: string; name: string; folder: string | null }[];
  skipped: { method: string; path: string; reason: string }[];
  suggestions: { name: string; type: string; scheme?: string; in?: string; parameter?: string }[];
};

export type WorkspaceImport = {
  project: Project;
  created_mocks: number;
  skipped: { entity: string; name: string; reason: string }[];
  oauth_clients_omitted: number;
};

export type AuditEvent = {
  id: string;
  actor_user_id: string | null;
  actor_display_name: string | null;
  project_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: unknown;
  created_at: number;
};

export type RequestLog = {
  id: string;
  project_id: string;
  mock_id: string | null;
  received_at: number;
  method: string;
  path: string;
  query: unknown;
  headers: unknown;
  body_preview: string | null;
  body_truncated: boolean;
  auth_result: string;
  matched: boolean;
  response_status: number | null;
  duration_ms: number;
  script_error: string | null;
};

export type MetricsSummary = {
  window: "24h";
  since: number;
  count: number;
  matched: number;
  unmatched: number;
  match_rate: number | null;
  mean_duration_ms: number | null;
  status_class: { "2xx": number; "3xx": number; "4xx": number; "5xx": number; other: number };
  script_stops: number;
  workspaces: number;
  busiest: { method: string; path: string; project_id: string; project_name: string; count: number }[];
};

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const response = await fetch(path, { ...init, headers, credentials: "same-origin" });
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  const data = text === "" ? null : (JSON.parse(text) as { message?: unknown; error?: unknown; setup_required?: unknown });
  if (!response.ok) {
    const error = typeof data?.error === "string" ? data.error : response.statusText;
    const message = typeof data?.message === "string" ? data.message : error;
    throw new ApiError(message, response.status, error, data?.setup_required === true);
  }
  return data as T;
}

export const api = {
  runtime: () => send<Runtime>("/api/runtime"),
  me: () => send<Me>("/api/me"),
  setup: (body: { email: string; display_name: string; password: string; workspace_name: string }) =>
    send<{ user: Me; project: Project | null }>("/api/setup", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    send<{ user: Me }>("/api/session", { method: "POST", body: JSON.stringify(body) }),
  logout: () => send<void>("/api/session", { method: "DELETE" }),
  users: () => send<Person[]>("/api/users"),
  createUser: (body: { email: string; display_name: string; password: string; is_system_admin?: boolean }) =>
    send<Person>("/api/users", { method: "POST", body: JSON.stringify(body) }),
  updateUser: (id: string, body: { disabled?: boolean; is_system_admin?: boolean; display_name?: string }) =>
    send<Person>(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  members: (projectId: string) => send<Member[]>(`/api/projects/${projectId}/members`),
  addMember: (projectId: string, body: { email: string; role: Role }) =>
    send<Member>(`/api/projects/${projectId}/members`, { method: "POST", body: JSON.stringify(body) }),
  updateMember: (projectId: string, userId: string, role: Role) =>
    send<{ user_id: string; role: Role }>(`/api/projects/${projectId}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),
  removeMember: (projectId: string, userId: string) =>
    send<void>(`/api/projects/${projectId}/members/${userId}`, { method: "DELETE" }),
  apiKeys: (projectId: string) => send<ManagementKey[]>(`/api/projects/${projectId}/api-keys`),
  createApiKey: (projectId: string, body: { name: string; scope?: "project" | "all" }) =>
    send<ManagementKey & { key: string }>(`/api/projects/${projectId}/api-keys`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  revokeApiKey: (projectId: string, keyId: string) =>
    send<void>(`/api/projects/${projectId}/api-keys/${keyId}`, { method: "DELETE" }),
  deleteProject: (id: string) => send<void>(`/api/projects/${id}`, { method: "DELETE" }),
  settings: () => send<InstallSettings>("/api/settings"),
  updateSettings: (body: Partial<InstallSettings>) =>
    send<InstallSettings>("/api/settings", { method: "PATCH", body: JSON.stringify(body) }),
  projects: () => send<Project[]>("/api/projects"),
  createProject: (body: { name: string; slug: string; description?: string | null }) =>
    send<Project>("/api/projects", { method: "POST", body: JSON.stringify(body) }),
  updateProject: (id: string, body: { name?: string; slug?: string; description?: string | null; settings?: Record<string, unknown> }) =>
    send<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  mocks: (projectId: string) => send<ServerMock[]>(`/api/projects/${projectId}/mocks`),
  requestLogs: (projectId: string, cursor?: string) => {
    const params = new URLSearchParams({ limit: "100" });
    if (cursor !== undefined) {
      params.set("cursor", cursor);
    }
    return send<{ items: RequestLog[]; next_cursor: string | null }>(
      `/api/projects/${projectId}/request-logs?${params.toString()}`,
    );
  },
  testRequest: (projectId: string, body: TestRequestInput) =>
    send<TestRequestResult>(`/api/projects/${projectId}/test-request`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createMock: (projectId: string, body: Record<string, unknown>) =>
    send<ServerMock>(`/api/projects/${projectId}/mocks`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateMock: (projectId: string, mockId: string, body: Record<string, unknown>) =>
    send<ServerMock>(`/api/projects/${projectId}/mocks/${mockId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteMock: (projectId: string, mockId: string) =>
    send<void>(`/api/projects/${projectId}/mocks/${mockId}`, { method: "DELETE" }),
  folders: (projectId: string) => send<Folder[]>(`/api/projects/${projectId}/folders`),
  createFolder: (projectId: string, name: string) =>
    send<Folder>(`/api/projects/${projectId}/folders`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  updateFolder: (projectId: string, folderId: string, body: { name?: string; position?: number }) =>
    send<Folder>(`/api/projects/${projectId}/folders/${folderId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteFolder: (projectId: string, folderId: string) =>
    send<void>(`/api/projects/${projectId}/folders/${folderId}`, { method: "DELETE" }),
  assets: (projectId: string) => send<AssetRef[]>(`/api/projects/${projectId}/assets`),
  uploadAsset: (projectId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return send<AssetRef>(`/api/projects/${projectId}/assets`, { method: "POST", body });
  },
  replaceAsset: (projectId: string, assetId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return send<AssetRef>(`/api/projects/${projectId}/assets/${assetId}`, { method: "PUT", body });
  },
  deleteAsset: (projectId: string, assetId: string) =>
    send<void>(`/api/projects/${projectId}/assets/${assetId}`, { method: "DELETE" }),
  profiles: (projectId: string) => send<Profile[]>(`/api/projects/${projectId}/auth-profiles`),
  oauthClients: (projectId: string) =>
    send<{ id: string; project_id: string; client_id: string; redirect_uris: unknown; created_at: number }[]>(
      `/api/projects/${projectId}/oauth-clients`,
    ),
  createProfile: (
    projectId: string,
    body: { name: string; kind: string; mock_id?: string; config: unknown },
  ) =>
    send<Profile>(`/api/projects/${projectId}/auth-profiles`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateProfile: (projectId: string, profileId: string, body: { name?: string; kind?: string; config?: unknown }) =>
    send<Profile>(`/api/projects/${projectId}/auth-profiles/${profileId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteProfile: (projectId: string, profileId: string) =>
    send<void>(`/api/projects/${projectId}/auth-profiles/${profileId}`, { method: "DELETE" }),
  mint: (projectId: string, profileId: string) =>
    send<{ token: string }>(`/api/projects/${projectId}/auth-profiles/${profileId}/mint`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  importOpenApi: (projectId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return send<OpenApiImport>(`/api/projects/${projectId}/import/openapi`, { method: "POST", body });
  },
  importWorkspace: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return send<WorkspaceImport>("/api/projects/import", { method: "POST", body });
  },
  downloadExport: async (projectId: string, slug: string) => {
    const response = await fetch(`/api/projects/${projectId}/export`, { credentials: "same-origin" });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { message?: unknown; error?: unknown } | null;
      const error = typeof data?.error === "string" ? data.error : response.statusText;
      const message = typeof data?.message === "string" ? data.message : error;
      throw new ApiError(message, response.status, error);
    }
    const blob = await response.blob();
    const match = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "");
    const filename = match?.[1] ?? `${slug}.mockrathon.json`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return filename;
  },
  auditLogs: (query: { projectId?: string; actorId?: string; action?: string; from?: number; to?: number }) => {
    const params = new URLSearchParams();
    if (query.projectId) {
      params.set("project_id", query.projectId);
    }
    if (query.actorId) {
      params.set("actor_user_id", query.actorId);
    }
    if (query.action) {
      params.set("action", query.action);
    }
    if (query.from !== undefined) {
      params.set("from", String(query.from));
    }
    if (query.to !== undefined) {
      params.set("to", String(query.to));
    }
    const queryString = params.toString();
    return send<AuditEvent[]>(`/api/audit-logs${queryString === "" ? "" : `?${queryString}`}`);
  },
  metrics: () => send<MetricsSummary>("/api/metrics/summary"),
};
