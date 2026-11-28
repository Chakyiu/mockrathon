import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { createIngress } from "./ingress/app.js";

test("control health returns 200", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const app = createControl(db);
  try {
    const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    assert.match(String(health.headers["content-type"]), /^application\/json/);
    assert.deepEqual(health.json(), { status: "ok" });

    const page = await app.inject({ method: "GET", url: "/missing" });
    assert.equal(page.statusCode, 200);
    assert.match(String(page.headers["content-type"]), /^text\/html/);
    assert.match(page.body, /Mockrathon/);

    const missing = await app.inject({ method: "GET", url: "/api/missing" });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.headers["x-mockrathon-matched"], undefined);
    assert.deepEqual(missing.json(), { error: "not_found" });
  } finally {
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ingress returns the unmatched-mock 404", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const app = createIngress(db);
  try {
    for (const url of ["/", "/health", "/p/demo/orders/42"]) {
      const response = await app.inject({ method: "GET", url });
      assert.equal(response.statusCode, 404);
      assert.equal(response.headers["x-mockrathon-matched"], "no");
      assert.match(String(response.headers["content-type"]), /^application\/json/);
      assert.deepEqual(response.json(), { error: "no_mock_matched" });
    }
    const posted = await app.inject({
      method: "POST",
      url: "/p/demo/orders",
      payload: "{}",
    });
    assert.equal(posted.statusCode, 404);
    assert.equal(posted.headers["x-mockrathon-matched"], "no");
    assert.deepEqual(posted.json(), { error: "no_mock_matched" });
  } finally {
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
