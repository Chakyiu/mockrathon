import type { AssetRef, Folder, Profile, ServerMock } from "./model";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type Project = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
};

export type Runtime = { ingress_origin: string };

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const response = await fetch(path, { ...init, headers });
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  const data = text === "" ? null : (JSON.parse(text) as { message?: unknown; error?: unknown });
  if (!response.ok) {
    const message =
      typeof data?.message === "string"
        ? data.message
        : typeof data?.error === "string"
          ? data.error
          : response.statusText;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export const api = {
  runtime: () => send<Runtime>("/api/runtime"),
  projects: () => send<Project[]>("/api/projects"),
  createProject: (body: { name: string; slug: string; description?: string | null }) =>
    send<Project>("/api/projects", { method: "POST", body: JSON.stringify(body) }),
  updateProject: (id: string, body: { name?: string; slug?: string; description?: string | null }) =>
    send<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  mocks: (projectId: string) => send<ServerMock[]>(`/api/projects/${projectId}/mocks`),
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
  deleteAsset: (projectId: string, assetId: string) =>
    send<void>(`/api/projects/${projectId}/assets/${assetId}`, { method: "DELETE" }),
  profiles: (projectId: string) => send<Profile[]>(`/api/projects/${projectId}/auth-profiles`),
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
};
