import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { bootstrapAdmin } from "./control/platform.js";
import { createIngress } from "./ingress/app.js";
import { login, rawFetch, runSignedIn } from "./test-auth.js";

test("setup accepts only loopback and issues an HttpOnly session", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const app = createControl(db);
  try {
    const remote = await app.inject({
      method: "POST",
      url: "/api/setup",
      remoteAddress: "203.0.113.8",
      headers: { "content-type": "application/json" },
      payload: setupBody("remote@example.com"),
    });
    assert.equal(remote.statusCode, 403);
    assert.equal(remote.json().error, "setup_loopback_only");

    const short = await app.inject({
      method: "POST",
      url: "/api/setup",
      remoteAddress: "127.0.0.1",
      headers: { "content-type": "application/json" },
      payload: { ...setupBody("ada@example.com"), password: "too-short" },
    });
    assert.equal(short.statusCode, 400);

    const created = await app.inject({
      method: "POST",
      url: "/api/setup",
      remoteAddress: "127.0.0.1",
      headers: { "content-type": "application/json" },
      payload: { ...setupBody("ada@example.com"), workspace_name: "Local" },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().user.is_system_admin, true);
    assert.equal(created.json().project.slug, "local");
    const cookie = String(created.headers["set-cookie"]);
    assert.match(cookie, /mockrathon_session=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const closed = await app.inject({
      method: "POST",
      url: "/api/setup",
      remoteAddress: "::1",
      headers: { "content-type": "application/json" },
      payload: setupBody("other@example.com"),
    });
    assert.equal(closed.statusCode, 409);

    const open = await app.inject({ method: "POST", url: "/api/projects", payload: { name: "X", slug: "x" } });
    assert.equal(open.statusCode, 401);
  } finally {
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bootstrap env creates one system admin", async () => {
  const previousEmail = process.env.MOCKRATHON_BOOTSTRAP_EMAIL;
  const previousPassword = process.env.MOCKRATHON_BOOTSTRAP_PASSWORD;
  process.env.MOCKRATHON_BOOTSTRAP_EMAIL = "boot@example.com";
  process.env.MOCKRATHON_BOOTSTRAP_PASSWORD = "password-password";
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  try {
    await bootstrapAdmin(db);
    await bootstrapAdmin(db);
    const row = db.sqlite.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
    assert.equal(row.n, 1);
    const admin = db.sqlite.prepare("SELECT email, is_system_admin FROM users").get() as {
      email: string;
      is_system_admin: number;
    };
    assert.equal(admin.email, "boot@example.com");
    assert.equal(admin.is_system_admin, 1);
  } finally {
    restoreEnv("MOCKRATHON_BOOTSTRAP_EMAIL", previousEmail);
    restoreEnv("MOCKRATHON_BOOTSTRAP_PASSWORD", previousPassword);
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("viewer cannot create a mock, and disabling a user ends the session", async () => {
  await withServers(async ({ control }) => {
    const anonymous = await rawFetch(`${control}/api/projects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Nope", slug: "nope" }),
    });
    assert.equal(anonymous.status, 401);

    const project = await api(control, "/api/projects", "POST", { name: "Shop", slug: "shop" });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    const me = await api(control, "/api/me", "GET");
    const ownerId = me.json.id as string;

    const viewer = await api(control, "/api/users", "POST", {
      email: "viewer@example.com",
      display_name: "Viewer",
      password: "viewer-password",
    });
    assert.equal(viewer.status, 201);
    const viewerId = viewer.json.id as string;
    assert.equal(
      (await api(control, `/api/projects/${projectId}/members`, "POST", {
        email: "viewer@example.com",
        role: "viewer",
      })).status,
      201,
    );

    const viewerCookie = await login(control, "viewer@example.com", "viewer-password");
    const denied = await call(control, `/api/projects/${projectId}/mocks`, "POST", viewerCookie, {
      name: "Hidden",
      method: "GET",
      path_template: "/hidden",
      body: { ok: true },
    });
    assert.equal(denied.status, 403);
    const readable = await call(control, `/api/projects/${projectId}/mocks`, "GET", viewerCookie);
    assert.equal(readable.status, 200);
    assert.equal((await call(control, `/api/projects/${projectId}/members`, "GET", viewerCookie)).status, 403);
    assert.equal(
      (await rawFetch(`${control}/api/projects/${projectId}/export`, { headers: { cookie: viewerCookie } })).status,
      403,
    );
    assert.equal(
      (await call(control, `/api/projects/${projectId}`, "PATCH", viewerCookie, { description: "Viewer cannot save this" })).status,
      403,
    );

    const editor = await api(control, "/api/users", "POST", {
      email: "editor@example.com",
      display_name: "Editor",
      password: "editor-password",
    });
    assert.equal(editor.status, 201);
    assert.equal(
      (await api(control, `/api/projects/${projectId}/members`, "POST", {
        email: "editor@example.com",
        role: "editor",
      })).status,
      201,
    );
    const editorCookie = await login(control, "editor@example.com", "editor-password");
    const created = await call(control, `/api/projects/${projectId}/mocks`, "POST", editorCookie, {
      name: "Item",
      method: "GET",
      path_template: "/items/:id",
      body: { ok: true },
    });
    assert.equal(created.status, 201);
    assert.equal(
      (await call(control, `/api/projects/${projectId}`, "PATCH", editorCookie, { description: "Editor cannot save this" })).status,
      403,
    );

    const maintainer = await api(control, "/api/users", "POST", {
      email: "admin@example.com",
      display_name: "Admin",
      password: "admin-passwordx",
    });
    assert.equal(maintainer.status, 201);
    assert.equal(
      (await api(control, `/api/projects/${projectId}/members`, "POST", {
        email: "admin@example.com",
        role: "admin",
      })).status,
      201,
    );
    const adminCookie = await login(control, "admin@example.com", "admin-passwordx");
    assert.equal(
      (await call(control, `/api/projects/${projectId}`, "PATCH", adminCookie, { description: "Admin can save this" })).status,
      200,
    );
    const demote = await call(control, `/api/projects/${projectId}/members/${ownerId}`, "PATCH", adminCookie, {
      role: "viewer",
    });
    assert.equal(demote.status, 403);

    const key = await api(control, `/api/projects/${projectId}/api-keys`, "POST", { name: "CI" });
    assert.equal(key.status, 201);
    const secret = key.json.key as string;
    assert.match(secret, /^mr_/);
    const listed = await api(control, `/api/projects/${projectId}/api-keys`, "GET");
    assert.equal(JSON.stringify(listed.json).includes(secret), false);
    const viaKey = await rawFetch(`${control}/api/projects/${projectId}/mocks`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Keyed",
        method: "GET",
        path_template: "/keyed",
        body: { ok: true },
      }),
    });
    assert.equal(viaKey.status, 201);
    const settingsViaKey = await rawFetch(`${control}/api/settings`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ request_log_retention_days: 3 }),
    });
    assert.equal(settingsViaKey.status, 403);
    assert.equal(
      (await api(control, `/api/projects/${projectId}/api-keys/${key.json.id as string}`, "DELETE")).status,
      204,
    );
    const revoked = await rawFetch(`${control}/api/me`, { headers: { authorization: `Bearer ${secret}` } });
    assert.equal(revoked.status, 401);

    const viewerSettings = await call(control, "/api/settings", "PATCH", viewerCookie, {
      request_log_retention_days: 2,
    });
    assert.equal(viewerSettings.status, 403);
    const saved = await api(control, "/api/settings", "PATCH", { request_log_retention_days: 9 });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.request_log_retention_days, 9);

    assert.equal((await api(control, `/api/users/${viewerId}`, "PATCH", { disabled: true })).status, 200);
    const stopped = await call(control, "/api/me", "GET", viewerCookie);
    assert.equal(stopped.status, 401);
    const relogin = await rawFetch(`${control}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "viewer@example.com", password: "viewer-password" }),
    });
    assert.equal(relogin.status, 401);
    assert.equal((await api(control, `/api/users/${ownerId}`, "PATCH", { disabled: true })).status, 400);

    const secondSystemAdmin = await api(control, "/api/users", "POST", {
      email: "system@example.com",
      display_name: "System",
      password: "system-passwordx",
      is_system_admin: true,
    });
    assert.equal(secondSystemAdmin.status, 201);
    const systemCookie = await login(control, "system@example.com", "system-passwordx");
    assert.equal((await call(control, `/api/projects/${projectId}/members`, "GET", systemCookie)).status, 200);
    assert.equal(
      (await rawFetch(`${control}/api/projects/${projectId}/export`, { headers: { cookie: systemCookie } })).status,
      200,
    );
  });
});

function setupBody(email: string) {
  return { email, display_name: "Ada", password: "password-password" };
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

async function withServers(fn: (urls: { control: string; ingress: string }) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const control = createControl(db);
  const ingress = createIngress(db);
  try {
    await control.listen({ host: "127.0.0.1", port: 0 });
    await ingress.listen({ host: "127.0.0.1", port: 0 });
    const urls = {
      control: `http://127.0.0.1:${portOf(control.server)}`,
      ingress: `http://127.0.0.1:${portOf(ingress.server)}`,
    };
    await runSignedIn(urls.control, () => fn(urls));
  } finally {
    await ingress.close();
    await control.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("expected a TCP port");
  }
  return address.port;
}

async function api(
  control: string,
  path: string,
  method: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await fetch(`${control}${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: text === "" ? {} : (JSON.parse(text) as Record<string, unknown>) };
}

async function call(
  control: string,
  path: string,
  method: string,
  cookie: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const headers: Record<string, string> = { cookie };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await fetch(`${control}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: text === "" ? {} : (JSON.parse(text) as Record<string, unknown>) };
}
