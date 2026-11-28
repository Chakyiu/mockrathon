import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  appendRequestLog,
  insertProject,
  openDatabase,
  pruneRequestLogs,
  REQUEST_LOG_RETENTION_DAYS,
  type RequestLogsTable,
} from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { createIngress } from "./ingress/app.js";
import { runSignedIn } from "./test-auth.js";

const DAY = 24 * 60 * 60 * 1000;

test("curl is in the log API within a second and secrets are omitted", async () => {
  await withServers(async ({ control, ingress }) => {
    const project = await api(`${control}/api/projects`, "POST", { name: "Shop", slug: "shop" });
    assert.equal(project.status, 201);
    const projectId = project.json.id as string;
    assert.equal(
      (await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Item",
        method: "GET",
        path_template: "/items/:id",
        body: { sku: "widget" },
      })).status,
      201,
    );
    assert.equal(
      (await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Echo",
        method: "POST",
        path_template: "/echo/*",
        body: { ok: true },
      })).status,
      201,
    );
    assert.equal(
      (await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Boom",
        method: "GET",
        path_template: "/boom",
        response_mode: "script",
        script_source: 'function handle() { throw new Error("boom-secret"); }',
      })).status,
      201,
    );

    const keyed = await api(`${control}/api/projects`, "POST", { name: "Keyed", slug: "keyed" });
    assert.equal(keyed.status, 201);
    const keyedId = keyed.json.id as string;
    assert.equal(
      (await api(`${control}/api/projects/${keyedId}/auth-profiles`, "POST", {
        name: "Key",
        kind: "api_key",
        config: { in: "query", name: "api_key", keys: ["k-1"] },
      })).status,
      201,
    );
    assert.equal(
      (await api(`${control}/api/projects/${keyedId}/mocks`, "POST", {
        name: "Ping",
        method: "GET",
        path_template: "/ping",
        body: { ok: true },
      })).status,
      201,
    );

    const ws = new WebSocket(control.replace(/^http/, "ws") + `/ws/projects/${projectId}/traffic`);
    const events = collect(ws);
    await opened(ws);

    const started = Date.now();
    const call = await fetch(`${ingress}/p/shop/items/42`, {
      headers: {
        authorization: "Bearer secret-token",
        cookie: "sid=abc",
        "proxy-authorization": "proxy-secret",
        "x-api-key": "header-key",
        "x-trace": "visible",
      },
    });
    assert.equal(call.status, 200);
    const listed = await logs(control, projectId);
    assert.ok(Date.now() - started < 1000, `log appeared after ${Date.now() - started}ms`);
    assert.equal(listed.status, 200);
    const item = listed.json.items[0];
    assert.ok(item !== undefined);
    assert.equal(item.path, "/items/42");
    assert.equal(item.method, "GET");
    assert.equal(item.matched, true);
    assert.equal(item.auth_result, "ok");
    assert.equal(item.response_status, 200);
    assert.equal(item.headers["x-trace"], "visible");
    assert.equal(item.headers.authorization, undefined);
    assert.equal(item.headers.cookie, undefined);
    assert.equal(item.headers["x-api-key"], undefined);
    assert.equal(item.headers["proxy-authorization"], undefined);
    const packed = JSON.stringify(item);
    assert.equal(packed.includes("secret-token"), false);
    assert.equal(packed.includes("sid=abc"), false);
    assert.equal(packed.includes("header-key"), false);
    assert.equal(packed.includes("proxy-secret"), false);

    const live = await withTimeout(events.next(), 1000, "websocket event");
    assert.equal(live.id, item.id);
    assert.equal(JSON.stringify(live).includes("secret-token"), false);

    const jsonCall = await fetch(`${ingress}/p/shop/echo/json`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "s3cret", sku: "widget" }),
    });
    assert.equal(jsonCall.status, 200);
    const jsonLog = await newest(control, projectId, "/echo/json");
    assert.deepEqual(JSON.parse(jsonLog.body_preview ?? ""), { sku: "widget" });
    assert.equal(JSON.stringify(jsonLog).includes("s3cret"), false);

    const formCall = await fetch(`${ingress}/p/shop/echo/form`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "client_secret=super-secret&name=ada",
    });
    assert.equal(formCall.status, 200);
    const formLog = await newest(control, projectId, "/echo/form");
    assert.equal(formLog.body_preview?.includes("name=ada"), true);
    assert.equal(JSON.stringify(formLog).includes("super-secret"), false);

    const binaryCall = await fetch(`${ingress}/p/shop/echo/bin`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: Buffer.from([1, 2, 3, 4]),
    });
    assert.equal(binaryCall.status, 200);
    const binaryLog = await newest(control, projectId, "/echo/bin");
    assert.equal(binaryLog.body_preview, "<binary 4 bytes>");

    const missed = await fetch(`${ingress}/p/shop/missing`);
    assert.equal(missed.status, 404);
    const missedLog = await newest(control, projectId, "/missing");
    assert.equal(missedLog.matched, false);
    assert.equal(missedLog.auth_result, "unmatched");
    assert.equal(missedLog.response_status, 404);

    const boom = await fetch(`${ingress}/p/shop/boom`);
    const boomBody = await boom.text();
    assert.equal(boom.status, 500);
    assert.equal(boomBody.includes("boom-secret"), false);
    const boomLog = await newest(control, projectId, "/boom");
    assert.match(boomLog.script_error ?? "", /boom-secret/);
    assert.equal(boomLog.response_status, 500);

    const keyedCall = await fetch(`${ingress}/p/keyed/ping?api_key=k-1&note=visible`);
    assert.equal(keyedCall.status, 200);
    const keyedLog = await newest(control, keyedId, "/ping");
    assert.equal(keyedLog.auth_result, "ok");
    assert.deepEqual(keyedLog.query, { note: "visible" });
    assert.equal(JSON.stringify(keyedLog).includes("k-1"), false);

    const full = await logs(control, projectId, "?limit=100");
    assert.equal(full.json.next_cursor, null);
    const walked: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 30; page += 1) {
      const query = cursor === null ? "?limit=1" : `?limit=1&cursor=${encodeURIComponent(cursor)}`;
      const slice = await logs(control, projectId, query);
      assert.ok(slice.json.items.length <= 1);
      if (slice.json.items[0] !== undefined) {
        walked.push(slice.json.items[0].id);
      }
      cursor = slice.json.next_cursor;
      if (cursor === null) {
        break;
      }
    }
    assert.deepEqual(walked, full.json.items.map((row) => row.id));

    const unknown = await fetch(`${control}/api/projects/${randomUUID()}/request-logs`);
    assert.equal(unknown.status, 404);
    const badLimit = await fetch(`${control}/api/projects/${projectId}/request-logs?limit=0`);
    assert.equal(badLimit.status, 400);
    ws.close();
  });
});

test("retention prune drops old request logs in batches", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  try {
    const now = Date.now();
    const keep = await insertProject(db.orm, project("keep", "{}"));
    const longer = await insertProject(
      db.orm,
      project("longer", JSON.stringify({ request_log_retention_days: 30 })),
    );
    const wipe = await insertProject(
      db.orm,
      project("wipe", JSON.stringify({ request_log_retention_days: 0 })),
    );
    await appendRequestLog(db.orm, log(keep.id, now - REQUEST_LOG_RETENTION_DAYS * DAY - 1));
    await appendRequestLog(db.orm, log(keep.id, now - REQUEST_LOG_RETENTION_DAYS * DAY));
    await appendRequestLog(db.orm, log(keep.id, now - DAY));
    await appendRequestLog(db.orm, log(longer.id, now - 15 * DAY));
    await appendRequestLog(db.orm, log(wipe.id, now - 1));

    assert.equal(await pruneRequestLogs(db.orm, now), 2);
    assert.deepEqual(await ages(db, keep.id), [now - REQUEST_LOG_RETENTION_DAYS * DAY, now - DAY]);
    assert.deepEqual(await ages(db, longer.id), [now - 15 * DAY]);
    assert.deepEqual(await ages(db, wipe.id), []);

    await db.orm
      .insertInto("settings")
      .values({ key: "request_log_retention_days", value_json: "1", updated_at: now })
      .execute();
    assert.equal(await pruneRequestLogs(db.orm, now), 1);
    assert.deepEqual(await ages(db, keep.id), [now - DAY]);
    assert.deepEqual(await ages(db, longer.id), [now - 15 * DAY]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

function project(slug: string, settingsJson: string) {
  const now = Date.now();
  return {
    id: randomUUID(),
    name: slug,
    slug,
    description: null,
    settings_json: settingsJson,
    created_at: now,
    updated_at: now,
  };
}

function log(projectId: string, receivedAt: number): RequestLogsTable {
  return {
    id: randomUUID(),
    project_id: projectId,
    mock_id: null,
    received_at: receivedAt,
    method: "GET",
    path: "/",
    query_json: null,
    headers_json: "{}",
    body_preview: null,
    body_truncated: 0,
    auth_result: "ok",
    matched: 1,
    response_status: 200,
    duration_ms: 1,
    script_error: null,
  };
}

async function ages(
  db: ReturnType<typeof openDatabase>,
  projectId: string,
): Promise<number[]> {
  const rows = await db.orm
    .selectFrom("request_logs")
    .select("received_at")
    .where("project_id", "=", projectId)
    .orderBy("received_at", "asc")
    .execute();
  return rows.map((row) => row.received_at);
}

type LogItem = {
  id: string;
  method: string;
  path: string;
  query: unknown;
  headers: Record<string, string>;
  body_preview: string | null;
  matched: boolean;
  auth_result: string;
  response_status: number | null;
  script_error: string | null;
};

async function newest(control: string, projectId: string, requestPath: string): Promise<LogItem> {
  const listed = await logs(control, projectId);
  const item = listed.json.items.find((row) => row.path === requestPath);
  assert.ok(item !== undefined, requestPath);
  return item;
}

async function logs(
  control: string,
  projectId: string,
  query = "",
): Promise<{ status: number; json: { items: LogItem[]; next_cursor: string | null } }> {
  const response = await fetch(`${control}/api/projects/${projectId}/request-logs${query}`);
  return {
    status: response.status,
    json: (await response.json()) as { items: LogItem[]; next_cursor: string | null },
  };
}

function collect(ws: WebSocket): { next: () => Promise<LogItem> } {
  const queue: LogItem[] = [];
  let waiter: ((item: LogItem) => void) | undefined;
  ws.addEventListener("message", (event) => {
    const item = JSON.parse(String(event.data)) as LogItem;
    if (waiter !== undefined) {
      const resolve = waiter;
      waiter = undefined;
      resolve(item);
      return;
    }
    queue.push(item);
  });
  return {
    next: () => {
      const existing = queue.shift();
      if (existing !== undefined) {
        return Promise.resolve(existing);
      }
      return new Promise((resolve) => {
        waiter = resolve;
      });
    },
  };
}

function opened(ws: WebSocket): Promise<void> {
  return withTimeout(
    new Promise((resolve, reject) => {
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", () => reject(new Error("websocket failed")));
    }),
    1000,
    "websocket open",
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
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
  return {
    status: response.status,
    json: text === "" ? {} : (JSON.parse(text) as Record<string, unknown>),
  };
}
