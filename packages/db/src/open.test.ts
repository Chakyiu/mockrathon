import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { databaseFilePath, openDatabase } from "./index.js";

test("sqlite URL maps to the data-volume file", () => {
  assert.equal(
    databaseFilePath("sqlite:///data/mockrathon.db"),
    "/data/mockrathon.db",
  );
});

test("postgres URL is rejected", () => {
  assert.throws(
    () => openDatabase("postgres://localhost/mockrathon"),
    /PostgreSQL/,
  );
});

test("openDatabase applies the schema and the documented pragmas", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const file = path.join(dir, "mockrathon.db");
  const db = openDatabase(`sqlite://${file}`);
  try {
    assert.equal(existsSync(file), true);
    assert.equal(db.sqlite.pragma("journal_mode", { simple: true }), "wal");
    assert.equal(db.sqlite.pragma("foreign_keys", { simple: true }), 1);
    assert.equal(db.sqlite.pragma("busy_timeout", { simple: true }), 5000);
    const tables = (
      db.sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    assert.deepEqual(tables, [
      "assets",
      "audit_logs",
      "auth_profiles",
      "folders",
      "mocks",
      "oauth_clients",
      "oauth_codes",
      "platform_api_keys",
      "project_members",
      "projects",
      "request_logs",
      "schema_migrations",
      "sessions",
      "settings",
      "users",
    ]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
