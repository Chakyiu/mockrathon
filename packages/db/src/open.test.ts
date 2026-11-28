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

test("openDatabase creates an empty file with the documented pragmas", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const file = path.join(dir, "mockrathon.db");
  const db = openDatabase(`sqlite://${file}`);
  try {
    assert.equal(existsSync(file), true);
    assert.equal(db.pragma("journal_mode", { simple: true }), "wal");
    assert.equal(db.pragma("foreign_keys", { simple: true }), 1);
    assert.equal(db.pragma("busy_timeout", { simple: true }), 5000);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all();
    assert.deepEqual(tables, []);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
