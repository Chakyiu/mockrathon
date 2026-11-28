import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { createIngress } from "./ingress/app.js";
import { login, rawFetch, runSignedIn } from "./test-auth.js";

const OPENAPI = {
  openapi: "3.0.3",
  info: { title: "Pets", version: "1.0.0" },
  paths: {
    "/pets": {
      get: {
        tags: ["pets"],
        operationId: "listPets",
        responses: {
          "200": {
            description: "ok",
            content: { "application/json": { example: { pets: ["a"] } } },
          },
        },
      },
    },
    "/pets/{petId}": {
      get: {
        tags: ["pets"],
        summary: "Get pet",
        responses: {
          "200": {
            description: "ok",
            content: { "application/json": { example: { id: "1", name: "Ada" } } },
          },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: { type: "http", scheme: "bearer" },
    },
  },
};

const HEALTH_YAML = `openapi: "3.0.3"
info:
  title: Health
  version: "1"
paths:
  /health:
    get:
      operationId: health
      responses:
        "200":
          description: ok
          content:
            application/json:
              example:
                ok: true
`;

test("openapi import, workspace round-trip, audit, and metrics", async () => {
  await withServers(async ({ control, ingress }) => {
    const project = await api(control, "/api/projects", "POST", { name: "Shop", slug: "shop" });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;

    const broken = await api(control, `/api/projects/${projectId}/import/openapi`, "POST", "{");
    assert.equal(broken.status, 400);
    assert.equal(typeof broken.json.message, "string");
    const swagger = await api(control, `/api/projects/${projectId}/import/openapi`, "POST", {
      swagger: "2.0",
      paths: {},
    });
    assert.equal(swagger.status, 400);

    const imported = await api(control, `/api/projects/${projectId}/import/openapi`, "POST", OPENAPI);
    assert.equal(imported.status, 200);
    const created = imported.json.created as { method: string; path_template: string; folder: string | null }[];
    assert.deepEqual(
      created.map((row) => `${row.method} ${row.path_template}`).sort(),
      ["GET /pets", "GET /pets/:petId"],
    );
    assert.equal(created.every((row) => row.folder === "pets"), true);
    const suggestions = imported.json.suggestions as { name: string; type: string }[];
    assert.equal(suggestions[0]?.name, "BearerAuth");
    assert.equal(suggestions[0]?.type, "http");
    const profiles = await api(control, `/api/projects/${projectId}/auth-profiles`, "GET");
    assert.equal(profiles.status, 200);
    assert.deepEqual(profiles.json, []);

    const yaml = await fetch(`${control}/api/projects/${projectId}/import/openapi`, {
      method: "POST",
      headers: { "content-type": "application/yaml" },
      body: HEALTH_YAML,
    });
    assert.equal(yaml.status, 200);
    const yamlBody = (await yaml.json()) as { created: { path_template: string }[] };
    assert.equal(yamlBody.created[0]?.path_template, "/health");

    const again = await api(control, `/api/projects/${projectId}/import/openapi`, "POST", OPENAPI);
    assert.equal(again.status, 200);
    assert.deepEqual(again.json.created, []);
    assert.ok((again.json.skipped as unknown[]).length >= 2);

    const token = "super-secret-token";
    const profile = await api(control, `/api/projects/${projectId}/auth-profiles`, "POST", {
      name: "Tokens",
      kind: "bearer",
      config: { tokens: [token] },
    });
    assert.equal(profile.status, 201);
    const client = await api(control, `/api/projects/${projectId}/oauth-clients`, "POST", {
      client_id: "app",
      redirect_uris: ["http://127.0.0.1/callback"],
    });
    assert.equal(client.status, 201);
    const secret = client.json.client_secret as string;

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
    const deniedImport = await call(control, `/api/projects/${projectId}/import/openapi`, "POST", editorCookie, OPENAPI);
    assert.equal(deniedImport.status, 403);
    const deniedExport = await call(control, `/api/projects/${projectId}/export`, "GET", editorCookie);
    assert.equal(deniedExport.status, 403);

    const exported = await fetch(`${control}/api/projects/${projectId}/export`);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /json/);
    const document = (await exported.json()) as { format: string; oauth_clients: { client_id: string }[] };
    const packed = JSON.stringify(document);
    assert.equal(document.format, "mockrathon.workspace.v1");
    assert.equal(packed.includes(token), true);
    assert.equal(packed.includes(secret), false);
    assert.equal(packed.includes("client_secret"), false);
    assert.equal(document.oauth_clients[0]?.client_id, "app");

    const copy = await fetch(`${control}/api/projects/import`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: packed,
    });
    assert.equal(copy.status, 201);
    const copied = (await copy.json()) as {
      project: { id: string; slug: string };
      created_mocks: number;
      oauth_clients_omitted: number;
    };
    assert.notEqual(copied.project.slug, "shop");
    assert.equal(copied.created_mocks, 3);
    assert.equal(copied.oauth_clients_omitted, 1);
    const copiedClients = await api(control, `/api/projects/${copied.project.id}/oauth-clients`, "GET");
    assert.deepEqual(copiedClients.json, []);

    const copiedPath = `${ingress}/p/${copied.project.slug}/pets/1`;
    const locked = await rawFetch(copiedPath);
    assert.equal(locked.status, 401);
    const served = await rawFetch(copiedPath, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(served.status, 200);
    const body = await served.json();
    assert.deepEqual(body, { id: "1", name: "Ada" });
    const original = await rawFetch(`${ingress}/p/shop/pets/1`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(original.status, 200);
    assert.deepEqual(await original.json(), body);

    const audit = await api(control, "/api/audit-logs", "GET");
    assert.equal(audit.status, 200);
    const rows = audit.json as unknown as { action: string; metadata: unknown }[];
    const text = JSON.stringify(rows);
    assert.equal(text.includes(token), false);
    assert.equal(text.includes(secret), false);
    assert.ok(rows.some((row) => row.action === "openapi.import"));
    assert.ok(rows.some((row) => row.action === "auth_profile.create"));
    assert.ok(rows.some((row) => row.action === "workspace.export"));
    assert.ok(rows.some((row) => row.action === "workspace.import"));
    assert.ok(rows.some((row) => row.action === "mock.create") === false);

    const metrics = await api(control, "/api/metrics/summary", "GET");
    assert.equal(metrics.status, 200);
    assert.equal(metrics.json.window, "24h");
    assert.ok((metrics.json.count as number) >= 1);
    assert.ok((metrics.json.matched as number) >= 1);
    assert.equal(typeof metrics.json.match_rate, "number");
    assert.ok(((metrics.json.status_class as { "2xx": number })["2xx"]) >= 1);
    assert.ok((metrics.json.busiest as unknown[]).length >= 1);
  });
});

test("workspace zip keeps a binary mock byte-identical", async () => {
  await withServers(async ({ control, ingress }) => {
    const project = await api(control, "/api/projects", "POST", { name: "Files", slug: "files" });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    const bytes = Buffer.from([0, 255, 10, 13, 0, 1, 127, 128]);
    const uploaded = await upload(control, projectId, bytes, "pixel.bin");
    assert.equal(uploaded.status, 201);
    const created = await api(control, `/api/projects/${projectId}/mocks`, "POST", {
      name: "Pixel",
      method: "GET",
      path_template: "/file",
      body_kind: "binary",
      asset_id: uploaded.json.id,
    });
    assert.equal(created.status, 201);

    const exported = await fetch(`${control}/api/projects/${projectId}/export`);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /zip/);
    const zip = Buffer.from(await exported.arrayBuffer());
    const imported = await fetch(`${control}/api/projects/import`, {
      method: "POST",
      headers: { "content-type": "application/zip" },
      body: zip,
    });
    assert.equal(imported.status, 201);
    const copy = (await imported.json()) as { project: { slug: string } };
    const served = await rawFetch(`${ingress}/p/${copy.project.slug}/file`);
    assert.equal(served.status, 200);
    assert.ok(Buffer.from(await served.arrayBuffer()).equals(bytes));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), uploaded.json.sha256);
  });
});

async function withServers(fn: (urls: { control: string; ingress: string }) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const control = createControl(db, { dataDir: dir });
  const ingress = createIngress(db, { dataDir: dir });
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
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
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

async function upload(
  control: string,
  projectId: string,
  bytes: Buffer,
  filename: string,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }), filename);
  const response = await fetch(`${control}/api/projects/${projectId}/assets`, { method: "POST", body: form });
  const json = (await response.json()) as Record<string, unknown>;
  return { status: response.status, json };
}
