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
import { runSignedIn } from "./test-auth.js";
import { pickMock, type IncomingMatch, type Matchable } from "./ingress/match.js";

test("priority outranks predicates, then predicate count outranks updated_at", () => {
  const broad = sample("broad", { priority: 5, updated: 1 });
  const narrow = sample("narrow", {
    priority: 0,
    updated: 50,
    query: [{ name: "status", op: "eq", value: "open" }],
  });
  const open = incoming({ query: { status: "open" } });
  assert.equal(pickMock([narrow, broad], "GET", "/search", open)?.id, "broad");

  const older = sample("older", {
    updated: 1,
    query: [{ name: "status", op: "eq", value: "open" }],
  });
  const newer = sample("newer", { updated: 50 });
  assert.equal(pickMock([newer, older], "GET", "/search", open)?.id, "older");
  assert.equal(pickMock([newer, older], "GET", "/search", incoming())?.id, "newer");
});

test("header, json, and raw predicates are AND and case rules follow the architecture", () => {
  const header = sample("header", {
    headers: [{ name: "X-Env", op: "eq", value: "prod" }],
  });
  assert.equal(
    pickMock([header], "GET", "/search", incoming({ headers: { "x-env": "prod" } }))?.id,
    "header",
  );
  assert.equal(
    pickMock([header], "GET", "/search", incoming({ headers: { "x-env": "dev" } })),
    undefined,
  );

  const contains = sample("contains", {
    query: [{ name: "q", op: "contains", value: "alpha" }],
  });
  assert.equal(
    pickMock([contains], "GET", "/search", incoming({ query: { q: "alphabet" } }))?.id,
    "contains",
  );

  const absent = sample("absent", {
    headers: [{ name: "x-debug", op: "absent" }],
  });
  assert.equal(pickMock([absent], "GET", "/search", incoming())?.id, "absent");
  assert.equal(
    pickMock([absent], "GET", "/search", incoming({ headers: { "x-debug": "1" } })),
    undefined,
  );

  const json = sample("json", {
    body: { type: "json", match: { user: { id: 7 } } },
  });
  assert.equal(
    pickMock(
      [json],
      "POST",
      "/search",
      incoming({ bodyText: JSON.stringify({ user: { id: 7, name: "a" }, extra: true }) }),
    )?.id,
    "json",
  );
  assert.equal(
    pickMock([json], "POST", "/search", incoming({ bodyText: JSON.stringify({ user: { id: 8 } }) })),
    undefined,
  );
  assert.equal(
    pickMock(
      [json],
      "POST",
      "/search",
      incoming({ bodyText: JSON.stringify({ user: { id: 7 } }), bodyTruncated: true }),
    ),
    undefined,
  );

  const raw = sample("raw", { body: { type: "raw", match: "<a/>" } });
  assert.equal(
    pickMock([raw], "POST", "/search", incoming({ bodyText: "<a/>" }))?.id,
    "raw",
  );
  assert.equal(pickMock([raw], "POST", "/search", incoming({ bodyText: "<a></a>" })), undefined);
});

test("integration: a shared path uses the predicate that matches", async () => {
  await withServers(async ({ control, ingress }) => {
    const projectId = await createProject(control);
    const specific = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Open",
      method: "GET",
      path_template: "/search",
      body: { which: "open" },
      match_query: [{ name: "status", op: "eq", value: "open" }],
    });
    assert.equal(specific.status, 201);
    const fallback = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Any",
      method: "GET",
      path_template: "/search",
      body: { which: "any" },
    });
    assert.equal(fallback.status, 201);

    const selected = await fetch(`${ingress}/p/shop/search?status=open`);
    assert.equal(selected.status, 200);
    assert.equal(selected.headers.get("x-mockrathon-mock-id"), specific.json.id);
    assert.deepEqual(await selected.json(), { which: "open" });

    const other = await fetch(`${ingress}/p/shop/search?status=closed`);
    assert.equal(other.headers.get("x-mockrathon-mock-id"), fallback.json.id);
    assert.deepEqual(await other.json(), { which: "any" });

    const headerMock = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Prod",
      method: "GET",
      path_template: "/tenant",
      body: { which: "prod" },
      match_headers: [{ name: "X-Env", op: "eq", value: "prod" }],
    });
    assert.equal(headerMock.status, 201);
    await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Tenant any",
      method: "GET",
      path_template: "/tenant",
      body: { which: "any" },
    });
    const prod = await fetch(`${ingress}/p/shop/tenant`, { headers: { "X-Env": "prod" } });
    assert.equal(prod.headers.get("x-mockrathon-mock-id"), headerMock.json.id);
    assert.deepEqual(await prod.json(), { which: "prod" });

    const bodyMock = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Sku",
      method: "POST",
      path_template: "/items",
      body: { which: "widget" },
      match_body: { type: "json", match: { sku: "widget" } },
    });
    assert.equal(bodyMock.status, 201);
    await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Items any",
      method: "POST",
      path_template: "/items",
      body: { which: "any" },
    });
    const widget = await fetch(`${ingress}/p/shop/items`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sku: "widget", qty: 2 }),
    });
    assert.equal(widget.headers.get("x-mockrathon-mock-id"), bodyMock.json.id);
    assert.deepEqual(await widget.json(), { which: "widget" });
    const otherSku = await fetch(`${ingress}/p/shop/items`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sku: "other" }),
    });
    assert.deepEqual(await otherSku.json(), { which: "any" });
  });
});

test("integration: xml, text, and empty bodies use their content types", async () => {
  await withServers(async ({ control, ingress }) => {
    const projectId = await createProject(control);
    const xml = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Xml",
      method: "GET",
      path_template: "/doc",
      body_kind: "xml",
      body_text: "<item id=\"1\"/>",
    });
    assert.equal(xml.status, 201);
    const xmlResponse = await fetch(`${ingress}/p/shop/doc`);
    assert.equal(xmlResponse.status, 200);
    assert.match(xmlResponse.headers.get("content-type") ?? "", /^application\/xml/);
    assert.equal(await xmlResponse.text(), "<item id=\"1\"/>");

    const text = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Text",
      method: "GET",
      path_template: "/note",
      body_kind: "text",
      body_text: "hello\n",
    });
    assert.equal(text.status, 201);
    const textResponse = await fetch(`${ingress}/p/shop/note`);
    assert.match(textResponse.headers.get("content-type") ?? "", /^text\/plain/);
    assert.equal(await textResponse.text(), "hello\n");

    const empty = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "Empty",
      method: "DELETE",
      path_template: "/note",
      body_kind: "empty",
      response_status: 204,
    });
    assert.equal(empty.status, 201);
    const emptyResponse = await fetch(`${ingress}/p/shop/note`, { method: "DELETE" });
    assert.equal(emptyResponse.status, 204);
    assert.equal(await emptyResponse.text(), "");
  });
});

test("integration: a binary response is byte-identical to the uploaded file", async () => {
  await withServers(async ({ control, ingress }) => {
    const projectId = await createProject(control);
    const bytes = Buffer.from([0, 255, 10, 13, 0, 1, 127, 128]);
    const uploaded = await upload(control, projectId, bytes, "pixel.bin");
    assert.equal(uploaded.status, 201);
    const assetId = uploaded.json.id;
    assert.equal(uploaded.json.byte_size, bytes.length);
    assert.equal(uploaded.json.sha256, createHash("sha256").update(bytes).digest("hex"));
    assert.equal(typeof assetId, "string");

    const meta = await api(`${control}/api/projects/${projectId}/assets/${assetId}`, "GET");
    assert.equal(meta.status, 200);
    assert.equal(meta.json.filename, "pixel.bin");
    assert.equal(meta.json.byte_size, bytes.length);

    const preview = await fetch(
      `${control}/api/projects/${projectId}/assets/${assetId}?download=1`,
    );
    assert.equal(preview.status, 200);
    assert.ok(Buffer.from(await preview.arrayBuffer()).equals(bytes));

    const other = await api(`${control}/api/projects`, "POST", { name: "Other", slug: "other" });
    assert.equal(other.status, 201);
    const foreign = await api(
      `${control}/api/projects/${other.json.id}/mocks`,
      "POST",
      {
        name: "Stolen",
        method: "GET",
        path_template: "/file",
        body_kind: "binary",
        asset_id: assetId,
      },
    );
    assert.equal(foreign.status, 400);

    const mock = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
      name: "File",
      method: "GET",
      path_template: "/files/:name",
      body_kind: "binary",
      asset_id: assetId,
    });
    assert.equal(mock.status, 201);
    const served = await fetch(`${ingress}/p/shop/files/pixel.bin`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("x-mockrathon-matched"), "yes");
    assert.equal(served.headers.get("x-mockrathon-mock-id"), mock.json.id);
    assert.match(served.headers.get("content-type") ?? "", /^application\/octet-stream/);
    assert.ok(Buffer.from(await served.arrayBuffer()).equals(bytes));

    const replacementBytes = Buffer.from([9, 8, 7, 6, 5]);
    const replacement = new FormData();
    replacement.append(
      "file",
      new Blob([new Uint8Array(replacementBytes)], { type: "application/octet-stream" }),
      "replacement.bin",
    );
    const replaced = await fetch(`${control}/api/projects/${projectId}/assets/${assetId}`, {
      method: "PUT",
      body: replacement,
    });
    assert.equal(replaced.status, 200);
    const replacedJson = (await replaced.json()) as Record<string, unknown>;
    assert.equal(replacedJson.id, assetId);
    assert.equal(replacedJson.filename, "replacement.bin");
    assert.equal(replacedJson.byte_size, replacementBytes.length);
    assert.equal(replacedJson.sha256, createHash("sha256").update(replacementBytes).digest("hex"));

    const servedReplacement = await fetch(`${ingress}/p/shop/files/replacement.bin`);
    assert.equal(servedReplacement.status, 200);
    assert.equal(servedReplacement.headers.get("x-mockrathon-mock-id"), mock.json.id);
    assert.ok(Buffer.from(await servedReplacement.arrayBuffer()).equals(replacementBytes));
  });
});

function sample(
  id: string,
  options: {
    priority?: number;
    updated?: number;
    query?: unknown;
    headers?: unknown;
    body?: unknown;
  } = {},
): Matchable {
  return {
    id,
    method: "*",
    path_template: "/search",
    priority: options.priority ?? 0,
    updated_at: options.updated ?? 1,
    body_kind: "json",
    response_mode: "static",
    match_query_json: options.query === undefined ? null : JSON.stringify(options.query),
    match_headers_json: options.headers === undefined ? null : JSON.stringify(options.headers),
    match_body_json: options.body === undefined ? null : JSON.stringify(options.body),
  };
}

function incoming(options: Partial<IncomingMatch> = {}): IncomingMatch {
  return {
    query: options.query ?? {},
    headers: options.headers ?? {},
    bodyText: options.bodyText ?? "",
    bodyTruncated: options.bodyTruncated ?? false,
  };
}

async function createProject(control: string): Promise<string> {
  const project = await api(`${control}/api/projects`, "POST", { name: "Shop", slug: "shop" });
  assert.equal(project.status, 201);
  return project.json.id as string;
}

async function upload(
  control: string,
  projectId: string,
  bytes: Buffer,
  filename: string,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }),
    filename,
  );
  const response = await fetch(`${control}/api/projects/${projectId}/assets`, {
    method: "POST",
    body: form,
  });
  const json = (await response.json()) as Record<string, unknown>;
  return { status: response.status, json };
}

async function withServers(
  fn: (urls: { control: string; ingress: string }) => Promise<void>,
): Promise<void> {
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
