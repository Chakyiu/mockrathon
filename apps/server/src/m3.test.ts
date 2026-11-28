import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { pathParams, pickMock, type Matchable } from "./ingress/match.js";
import { createIngress } from "./ingress/app.js";
import { runSignedIn } from "./test-auth.js";
import { SCRIPT_TIMEOUT_MS_MAX } from "./sandbox/limits.js";

const LOOP = `function handle() {
  const box = { n: 0 };
  while (true) {
    box.n += 1;
  }
}`;

const ALLOC = `function handle() {
  const chunks = [];
  let text = "x";
  while (true) {
    text += text;
    chunks.push(text, new Uint8Array(1024 * 256));
  }
}`;

const ECHO = `function handle(request) {
  return {
    status: 201,
    headers: { "X-Echo": request.params.id },
    body: { id: request.params.id, n: request.query.n, echo: request.bodyJson },
  };
}`;

const OK = `function handle() {
  return { body: { ok: true } };
}`;

test("script mocks match and path params are captured", () => {
  const script: Matchable = {
    id: "script",
    method: "GET",
    path_template: "/items/:id",
    priority: 0,
    updated_at: 1,
    body_kind: "empty",
    response_mode: "script",
  };
  assert.equal(pickMock([script], "GET", "/items/42")?.id, "script");
  assert.equal(pickMock([{ ...script, response_mode: "wasm" }], "GET", "/items/42"), undefined);
  assert.deepEqual(pathParams("/items/:id", "/items/42"), { id: "42" });
  assert.deepEqual(pathParams("/files/*", "/files/a/b"), {});
});

test("integration: handle(request) builds the response", { timeout: 20_000 }, async () => {
  await withServers(async ({ control, ingress }) => {
    const projectId = await createProject(control);
    const created = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Echo",
      method: "POST",
      path_template: "/items/:id",
      response_status: 200,
      response_headers: [{ name: "X-Base", value: "yes" }],
      response_mode: "script",
      script_source: ECHO,
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.response_mode, "script");
    assert.equal(created.json.script_source, ECHO);

    const response = await fetch(`${ingress}/p/shop/items/7?n=3`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ a: 1 }),
    });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("x-mockrathon-matched"), "yes");
    assert.equal(response.headers.get("x-mockrathon-mock-id"), created.json.id);
    assert.equal(response.headers.get("x-mockrathon-script-error"), null);
    assert.equal(response.headers.get("x-base"), "yes");
    assert.equal(response.headers.get("x-echo"), "7");
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    assert.deepEqual(await response.json(), { id: "7", n: "3", echo: { a: 1 } });
  });
});

test(
  "integration: an infinite loop returns script_failed and the next request succeeds",
  { timeout: 20_000 },
  async () => {
    await withServers(async ({ control, ingress }) => {
      const projectId = await createProject(control);
      const ok = await scriptMock(control, projectId, "Ok", "GET", "/ok", OK, 202);
      assert.equal(ok.status, 201);
      const loop = await scriptMock(control, projectId, "Loop", "GET", "/loop", LOOP, 200);
      assert.equal(loop.status, 201);

      const warm = await fetch(`${ingress}/p/shop/ok`);
      assert.equal(warm.status, 202);
      assert.deepEqual(await warm.json(), { ok: true });

      const started = performance.now();
      const hung = await fetch(`${ingress}/p/shop/loop`);
      const elapsed = performance.now() - started;
      assert.equal(hung.status, 500);
      assert.equal(hung.headers.get("x-mockrathon-script-error"), "1");
      assert.equal(hung.headers.get("x-mockrathon-matched"), "yes");
      assert.deepEqual(await hung.json(), { error: "script_failed" });
      assert.ok(elapsed >= 50, `elapsed ${elapsed}ms`);
      assert.ok(elapsed < SCRIPT_TIMEOUT_MS_MAX, `elapsed ${elapsed}ms`);

      const again = await fetch(`${ingress}/p/shop/ok`);
      assert.equal(again.status, 202);
      assert.equal(again.headers.get("x-mockrathon-script-error"), null);
      assert.deepEqual(await again.json(), { ok: true });
    });
  },
);

test(
  "integration: an allocation loop disposes the isolate and the parent keeps serving",
  { timeout: 20_000 },
  async () => {
    await withServers(async ({ control, ingress }) => {
      const projectId = await createProject(control, {
        script_memory_mb: 8,
        script_timeout_ms: SCRIPT_TIMEOUT_MS_MAX,
      });
      const ok = await scriptMock(control, projectId, "Ok", "GET", "/ok", OK, 200);
      assert.equal(ok.status, 201);
      const alloc = await scriptMock(control, projectId, "Alloc", "GET", "/alloc", ALLOC, 200);
      assert.equal(alloc.status, 201);
      const stat = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Static",
        method: "GET",
        path_template: "/static",
        body: { served: true },
      });
      assert.equal(stat.status, 201);

      const warm = await fetch(`${ingress}/p/shop/ok`);
      assert.equal(warm.status, 200);

      const started = performance.now();
      const boom = await fetch(`${ingress}/p/shop/alloc`);
      const elapsed = performance.now() - started;
      assert.equal(boom.status, 500);
      assert.equal(boom.headers.get("x-mockrathon-script-error"), "1");
      assert.deepEqual(await boom.json(), { error: "script_failed" });
      assert.ok(
        elapsed < SCRIPT_TIMEOUT_MS_MAX / 2,
        `allocation elapsed ${elapsed}ms; memory limit did not stop the script`,
      );

      const served = await fetch(`${ingress}/p/shop/static`);
      assert.equal(served.status, 200);
      assert.deepEqual(await served.json(), { served: true });
      const health = await fetch(`${control}/health`);
      assert.equal(health.status, 200);
      const again = await fetch(`${ingress}/p/shop/ok`);
      assert.equal(again.status, 200);
      assert.deepEqual(await again.json(), { ok: true });
    });
  },
);

async function createProject(
  control: string,
  settings?: Record<string, number>,
): Promise<string> {
  const project = await api(`${control}/api/projects`, "POST", {
    name: "Shop",
    slug: "shop",
    settings,
  });
  assert.equal(project.status, 201);
  return project.json.id as string;
}

function scriptMock(
  control: string,
  projectId: string,
  name: string,
  method: string,
  pathTemplate: string,
  source: string,
  status: number,
) {
  return api(`${control}/api/projects/${projectId}/mocks`, "POST", {
    name,
    method,
    path_template: pathTemplate,
    response_status: status,
    response_mode: "script",
    script_source: source,
  });
}

async function withServers(
  fn: (urls: { control: string; ingress: string }) => Promise<void>,
): Promise<void> {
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
  url: string,
  method: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
  return { status: response.status, json };
}
