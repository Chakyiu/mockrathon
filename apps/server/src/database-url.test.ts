import assert from "node:assert/strict";
import test from "node:test";
import { selectDatabaseUrl } from "./database-url.js";

const fallback = "sqlite:///tmp/mockrathon.db";

test("an explicit postgres URL is kept", () => {
  assert.equal(
    selectDatabaseUrl({
      configured: "postgres://db.internal/mockrathon",
      sqliteFallback: fallback,
      postgresHost: "postgres",
      postgresUser: "mockrathon",
      postgresPassword: "mockrathon",
      postgresDatabase: "mockrathon",
      postgresHostResolves: false,
    }),
    "postgres://db.internal/mockrathon",
  );
});

test("the default sqlite URL switches when the postgres host resolves", () => {
  assert.equal(
    selectDatabaseUrl({
      configured: "sqlite:///data/mockrathon.db",
      sqliteFallback: fallback,
      postgresHost: "postgres",
      postgresUser: "mockrathon",
      postgresPassword: "p@ss",
      postgresDatabase: "mockrathon",
      postgresHostResolves: true,
    }),
    "postgres://mockrathon:p%40ss@postgres:5432/mockrathon",
  );
});

test("a custom sqlite URL stays when the postgres host resolves", () => {
  assert.equal(
    selectDatabaseUrl({
      configured: "sqlite:///data/other.db",
      sqliteFallback: fallback,
      postgresHost: "postgres",
      postgresUser: undefined,
      postgresPassword: undefined,
      postgresDatabase: undefined,
      postgresHostResolves: true,
    }),
    "sqlite:///data/other.db",
  );
});

test("sqlite is unchanged when the postgres host does not resolve", () => {
  assert.equal(
    selectDatabaseUrl({
      configured: undefined,
      sqliteFallback: fallback,
      postgresHost: "postgres",
      postgresUser: "mockrathon",
      postgresPassword: "mockrathon",
      postgresDatabase: "mockrathon",
      postgresHostResolves: false,
    }),
    fallback,
  );
});
