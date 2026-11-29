import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase, openEphemeralPostgres, type AppDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { createIngress } from "./ingress/app.js";
import { runSignedIn } from "./test-auth.js";
import { pathMatches, pickMock, type Matchable } from "./ingress/match.js";

test("path params match and a more specific template wins", () => {
  assert.equal(pathMatches("/items/:id", "/items/42"), true);
  assert.equal(pathMatches("/items/:id", "/items"), false);
  assert.equal(pathMatches("/items/:id", "/items/42/extra"), false);
  assert.equal(pathMatches("/files/*", "/files/a/b"), true);
  assert.equal(pathMatches("/files/*", "/files"), false);
  assert.equal(pathMatches("/", "/"), true);

  const specific = candidate("specific", "/items/42", 0, 1);
  const param = candidate("param", "/items/:id", 10, 2);
  assert.equal(pickMock([param, specific], "GET", "/items/42")?.id, "specific");
  assert.equal(pickMock([param], "POST", "/items/42"), undefined);
  assert.equal(pickMock([{ ...param, method: "*" }], "POST", "/items/9")?.id, "param");
});

const backends: { name: string; open: () => Promise<AppDatabase> }[] = [
  { name: "sqlite", open: openTempSqlite },
];
const postgresUrl = process.env.MOCKRATHON_TEST_POSTGRES_URL;
if (postgresUrl !== undefined && postgresUrl !== "") {
  backends.push({
    name: "postgres",
    open: () => openEphemeralPostgres(postgresUrl),
  });
}

for (const backend of backends) {
test(`integration: created mock is served with status, body, and delay (${backend.name})`, async () => {
  await withServers(backend.open, async ({ control, ingress }) => {
    const project = await api(`${control}/api/projects`, "POST", {
      name: "Shop",
      slug: "shop",
    });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    const created = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Item",
      method: "GET",
      path_template: "/items/:id",
      response_status: 201,
      delay_ms: 250,
      response_headers: [{ name: "X-Demo", value: "yes" }],
      body: { sku: "widget" },
    });
    assert.equal(created.status, 201);
    const mockId = created.json.id as string;

    const started = performance.now();
    const response = await fetch(`${ingress}/p/shop/items/42`);
    const elapsed = performance.now() - started;
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("x-mockrathon-matched"), "yes");
    assert.equal(response.headers.get("x-mockrathon-mock-id"), mockId);
    assert.equal(response.headers.get("x-demo"), "yes");
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    assert.deepEqual(await response.json(), { sku: "widget" });
    assert.ok(elapsed >= 250, `elapsed ${elapsed}ms`);

    const wrongMethod = await fetch(`${ingress}/p/shop/items/42`, { method: "POST" });
    assert.equal(wrongMethod.status, 404);
    assert.equal(wrongMethod.headers.get("x-mockrathon-matched"), "no");
  });
});

test(`integration: unknown path returns X-Mockrathon-Matched no (${backend.name})`, async () => {
  await withServers(backend.open, async ({ control, ingress }) => {
    const project = await api(`${control}/api/projects`, "POST", {
      name: "Shop",
      slug: "shop",
    });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    const created = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Item",
      method: "GET",
      path_template: "/items/:id",
      body: { ok: true },
    });
    assert.equal(created.status, 201);

    const response = await fetch(`${ingress}/p/shop/missing`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("x-mockrathon-matched"), "no");
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    assert.deepEqual(await response.json(), { error: "no_mock_matched" });
  });
});

test(`control crud updates and deletes projects and mocks (${backend.name})`, async () => {
  await withServers(backend.open, async ({ control, ingress }) => {
    const created = await api(`${control}/api/projects`, "POST", {
      name: "Shop",
      slug: "shop",
      description: "demo",
    });
    assert.equal(created.status, 201);
    const projectId = created.json.id as string;
    const conflict = await api(`${control}/api/projects`, "POST", {
      name: "Other",
      slug: "shop",
    });
    assert.equal(conflict.status, 409);

    const reserved = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Reserved",
      method: "GET",
      path_template: "/.mockrathon/jwks",
      body: {},
    });
    assert.equal(reserved.status, 400);

    const mock = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Item",
      description: "First line\n\nSecond line",
      method: "get",
      path_template: "/items/:id",
      case_enabled: false,
      body: { sku: "old" },
    });
    assert.equal(mock.status, 201);
    assert.equal(mock.json.method, "GET");
    assert.equal(mock.json.description, "First line\n\nSecond line");
    assert.equal(mock.json.case_enabled, false);
    const mockId = mock.json.id as string;

    const patched = await api(
      `${control}/api/projects/${projectId}/mocks/${mockId}`,
      "PATCH",
      { body: { sku: "new" }, response_status: 202, case_enabled: true },
    );
    assert.equal(patched.status, 200);
    assert.equal(patched.json.response_status, 202);
    assert.equal(patched.json.case_enabled, true);

    const listed = await api(`${control}/api/projects/${projectId}/mocks`, "GET");
    assert.equal(listed.status, 200);
    assert.equal(Array.isArray(listed.json) && listed.json.length, 1);

    const served = await fetch(`${ingress}/p/shop/items/7`);
    assert.equal(served.status, 202);
    assert.deepEqual(await served.json(), { sku: "new" });

    const caseDisabled = await api(
      `${control}/api/projects/${projectId}/mocks/${mockId}`,
      "PATCH",
      { case_enabled: false },
    );
    assert.equal(caseDisabled.status, 200);
    assert.equal(caseDisabled.json.enabled, true);
    assert.equal(caseDisabled.json.case_enabled, false);
    const caseHidden = await fetch(`${ingress}/p/shop/items/7`);
    assert.equal(caseHidden.status, 404);

    const caseEnabled = await api(
      `${control}/api/projects/${projectId}/mocks/${mockId}`,
      "PATCH",
      { case_enabled: true },
    );
    assert.equal(caseEnabled.status, 200);

    const disabled = await api(
      `${control}/api/projects/${projectId}/mocks/${mockId}`,
      "PATCH",
      { enabled: false },
    );
    assert.equal(disabled.status, 200);
    assert.equal(disabled.json.enabled, false);
    const hidden = await fetch(`${ingress}/p/shop/items/7`);
    assert.equal(hidden.status, 404);
    assert.equal(hidden.headers.get("x-mockrathon-matched"), "no");

    const removed = await api(
      `${control}/api/projects/${projectId}/mocks/${mockId}`,
      "DELETE",
    );
    assert.equal(removed.status, 204);
    const after = await fetch(`${ingress}/p/shop/items/7`);
    assert.equal(after.status, 404);
    assert.equal(after.headers.get("x-mockrathon-matched"), "no");

    const deletedProject = await api(`${control}/api/projects/${projectId}`, "DELETE");
    assert.equal(deletedProject.status, 204);
    const gone = await api(`${control}/api/projects/${projectId}`, "GET");
    assert.equal(gone.status, 404);
  });
});
}

function candidate(
  id: string,
  pathTemplate: string,
  priority: number,
  updatedAt: number,
): Matchable {
  return {
    id,
    method: "GET",
    path_template: pathTemplate,
    priority,
    updated_at: updatedAt,
    body_kind: "json",
    response_mode: "static",
  };
}

function openTempSqlite(): Promise<AppDatabase> {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const close = db.close.bind(db);
  return Promise.resolve({
    ...db,
    close() {
      close();
      rmSync(dir, { recursive: true, force: true });
    },
  });
}

async function withServers(
  open: () => Promise<AppDatabase>,
  fn: (urls: { control: string; ingress: string }) => Promise<void>,
): Promise<void> {
  const db = await open();
  try {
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
    }
  } finally {
    await db.close();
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
    text === "" ? {} : (JSON.parse(text) as Record<string, unknown> & { length?: number });
  return { status: response.status, json };
}
