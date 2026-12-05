import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { createIngress } from "./ingress/app.js";
import { INTERNAL_SAMPLE_HEADER } from "./internal-sample.js";
import { runSignedIn } from "./test-auth.js";

test("folders group a mock and deletion clears folder_id", async () => {
  await withServers(async ({ control }) => {
    const project = await api(`${control}/api/projects`, "POST", {
      name: "Shop",
      slug: "shop",
    });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;

    const missing = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Item",
      method: "GET",
      path_template: "/items/:id",
      folder_id: "00000000-0000-4000-8000-000000000000",
      body: { ok: true },
    });
    assert.equal(missing.status, 400);

    const folder = await api(`${control}/api/projects/${projectId}/folders`, "POST", {
      name: "Items",
    });
    assert.equal(folder.status, 201);
    const folderId = folder.json.id as string;

    const created = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Item",
      method: "GET",
      path_template: "/items/:id",
      folder_id: folderId,
      body: { ok: true },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.folder_id, folderId);
    const mockId = created.json.id as string;

    const listed = await api(`${control}/api/projects/${projectId}/folders`, "GET");
    assert.equal(listed.status, 200);
    assert.equal(Array.isArray(listed.json) && listed.json.length, 1);

    const renamed = await api(`${control}/api/projects/${projectId}/folders/${folderId}`, "PATCH", {
      name: "Catalog",
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.name, "Catalog");

    const removed = await api(
      `${control}/api/projects/${projectId}/folders/${folderId}`,
      "DELETE",
    );
    assert.equal(removed.status, 204);
    const mock = await api(`${control}/api/projects/${projectId}/mocks/${mockId}`, "GET");
    assert.equal(mock.status, 200);
    assert.equal(mock.json.folder_id, null);

    const assets = await api(`${control}/api/projects/${projectId}/assets`, "GET");
    assert.equal(assets.status, 200);
    assert.deepEqual(assets.json, []);
  });
});

test("ingress allows the builder origin to read a response", async () => {
  await withServers(async ({ control, ingress }) => {
    const runtime = await api(`${control}/api/runtime`, "GET");
    assert.equal(runtime.status, 200);
    assert.match(String(runtime.json.ingress_origin), /^http:\/\/127\.0\.0\.1:\d+$/);

    const preflight = await fetch(`${ingress}/p/shop/items/1`, {
      method: "OPTIONS",
      headers: {
        origin: "http://127.0.0.1:8088",
        "access-control-request-method": "GET",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");

    const response = await fetch(`${ingress}/p/shop/missing`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(response.headers.get("x-mockrathon-matched"), "no");
  });
});

test("sample run uses the control server to reach a script mock", async () => {
  await withServers(async ({ control }) => {
    const project = await api(`${control}/api/projects`, "POST", {
      name: "Local",
      slug: "local",
    });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    const created = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Otherwise",
      method: "GET",
      path_template: "/health",
      response_mode: "script",
      script_source: "function handle(request) { return { status: 200, body: { ok: true } }; }",
    });
    assert.equal(created.status, 201);

    const sample = await api(`${control}/api/projects/${projectId}/test-request`, "POST", {
      method: "GET",
      path: "/health",
      query: "status=paid",
      headers: [],
      body: "",
    });
    assert.equal(sample.status, 200);
    assert.equal(sample.json.status, 200);
    assert.equal(sample.json.matched, true);
    assert.equal(sample.json.mock_id, created.json.id);
    assert.deepEqual(JSON.parse(String(sample.json.body_text)), { ok: true });
  });
});

test("sample run is not rejected by configured auth", async () => {
  await withServers(async ({ control, ingress }) => {
    const project = await api(`${control}/api/projects`, "POST", {
      name: "Cases",
      slug: "cases",
    });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    const profile = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
      name: "Bearer",
      kind: "bearer",
      config: { tokens: ["caller-token"] },
    });
    assert.equal(profile.status, 201);
    const created = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Otherwise",
      method: "POST",
      path_template: "/api/v1/cases",
      response_mode: "script",
      script_source: "function handle(request) { return { status: 200, body: { ok: true } }; }",
    });
    assert.equal(created.status, 201);

    const locked = await fetch(`${ingress}/p/cases/api/v1/cases`, { method: "POST" });
    assert.equal(locked.status, 401);
    const forged = await fetch(`${ingress}/p/cases/api/v1/cases`, {
      method: "POST",
      headers: { [INTERNAL_SAMPLE_HEADER]: "forged" },
    });
    assert.equal(forged.status, 401);

    const sample = await api(`${control}/api/projects/${projectId}/test-request`, "POST", {
      method: "POST",
      path: "/api/v1/cases",
      query: "status=paid",
      headers: [],
      body: "",
    });
    assert.equal(sample.status, 200);
    assert.equal(sample.json.status, 200);
    assert.equal(sample.json.matched, true);
    assert.equal(sample.json.mock_id, created.json.id);
    assert.deepEqual(JSON.parse(String(sample.json.body_text)), { ok: true });

    const logs = await api(`${control}/api/projects/${projectId}/request-logs`, "GET");
    assert.equal(logs.status, 200);
    const items = logs.json.items as { response_status: number }[];
    assert.equal(items.length, 2);
    assert.equal(items.every((item) => item.response_status === 401), true);
  });
});

async function withServers(
  fn: (urls: { control: string; ingress: string }) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const ingress = createIngress(db);
  await ingress.listen({ host: "127.0.0.1", port: 0 });
  const ingressUrl = `http://127.0.0.1:${portOf(ingress.server)}`;
  const control = createControl(db, { ingressUrl });
  try {
    await control.listen({ host: "127.0.0.1", port: 0 });
    const urls = {
      control: `http://127.0.0.1:${portOf(control.server)}`,
      ingress: ingressUrl,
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
  url: string,
  method: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> & { length?: number } }> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json =
    text === ""
      ? {}
      : (JSON.parse(text) as Record<string, unknown> & { length?: number });
  return { status: response.status, json };
}
