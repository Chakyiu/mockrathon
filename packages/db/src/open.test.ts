import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { sql } from "kysely";
import { Pool } from "pg";
import { databaseFilePath, openDatabase, openDatabaseAsync } from "./index.js";

const TABLES = [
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
];

test("sqlite URL maps to the data-volume file", () => {
  assert.equal(
    databaseFilePath("sqlite:///data/mockrathon.db"),
    "/data/mockrathon.db",
  );
});

test("sync openDatabase rejects a postgres URL", () => {
  assert.throws(
    () => openDatabase("postgres://localhost/mockrathon"),
    /openDatabaseAsync/,
  );
});

const postgresUrl = process.env.MOCKRATHON_TEST_POSTGRES_URL ?? "";

test(
  "postgres applies the same migrations twice",
  { skip: postgresUrl === "" ? "MOCKRATHON_TEST_POSTGRES_URL is unset" : false },
  async () => {
    const schema = `t${randomBytes(8).toString("hex")}`;
    const admin = new Pool({
      connectionString: postgresUrl,
      max: 1,
      connectionTimeoutMillis: 5000,
    });
    admin.on("error", () => undefined);
    let opened: Awaited<ReturnType<typeof openDatabaseAsync>> | undefined;
    let second: Awaited<ReturnType<typeof openDatabaseAsync>> | undefined;
    try {
      await admin.query(`create schema ${schema}`);
      opened = await openDatabaseAsync(postgresUrl, { schema });
      await opened.ping();
      await opened.close();
      opened = undefined;
      second = await openDatabaseAsync(postgresUrl, { schema });
      await second.ping();
      const result = await sql<{ name: string }>`
        select table_name as name
        from information_schema.tables
        where table_schema = current_schema() and table_type = 'BASE TABLE'
        order by table_name
      `.execute(second.orm);
      assert.deepEqual(
        result.rows.map((row) => row.name),
        TABLES,
      );
    } finally {
      await Promise.resolve(opened?.close()).catch(() => undefined);
      await Promise.resolve(second?.close()).catch(() => undefined);
      await admin.query(`drop schema if exists ${schema} cascade`).catch(() => undefined);
      await admin.end();
    }
  },
);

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
    assert.deepEqual(tables, TABLES);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
