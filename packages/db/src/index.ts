import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { Kysely, PostgresDialect, SqliteDialect, sql } from "kysely";
import { Pool, types, type PoolClient } from "pg";
import type { Schema } from "./schema.js";

// pg returns BIGINT as text. Millisecond timestamps fit in a JS number.
types.setTypeParser(20, (value) => Number(value));

export type {
  AssetsTable,
  AuditLogsTable,
  AuthProfilesTable,
  FoldersTable,
  MocksTable,
  OauthClientsTable,
  OauthCodesTable,
  PlatformApiKeysTable,
  ProjectMembersTable,
  ProjectsTable,
  RequestLogsTable,
  Schema,
  SessionsTable,
  SettingsTable,
  UsersTable,
} from "./schema.js";
export {
  countActiveSystemAdmins,
  countUsers,
  deleteMember,
  deleteSession,
  deleteSessionsForUser,
  getApiKeyByHash,
  getMember,
  getSessionByHash,
  getUser,
  getUserByEmail,
  insertApiKey,
  insertMember,
  insertSession,
  insertUser,
  listApiKeys,
  listMembers,
  listMembershipsForUser,
  listSettings,
  listUsers,
  revokeApiKey,
  touchApiKey,
  updateMemberRole,
  updateUser,
  writeSetting,
} from "./platform-repo.js";
export {
  appendRequestLog,
  listRequestLogs,
  pruneRequestLogs,
  REQUEST_LOG_PREVIEW_CHARS,
  REQUEST_LOG_RETENTION_DAYS,
  requestLogPreviewChars,
} from "./request-logs.js";
export {
  deleteAuthProfile,
  deleteOauthClient,
  getAuthProfile,
  getDefaultAuthProfile,
  getOauthClientByClientId,
  insertAuthProfile,
  insertOauthClient,
  insertOauthCode,
  listAuthProfiles,
  listOauthClients,
  takeOauthCode,
  updateAuthProfile,
} from "./auth-repo.js";
export {
  insertAudit,
  listAuditLogs,
  summarizeRequests,
  type AuditQuery,
  type RequestSummary,
} from "./observe.js";
export {
  deleteAsset,
  deleteFolder,
  deleteMock,
  deleteProject,
  getAsset,
  getFolder,
  getMock,
  getProject,
  getProjectBySlug,
  insertAsset,
  insertFolder,
  insertMock,
  insertProject,
  listAssetUsers,
  listAssets,
  listFolders,
  listMatchCandidates,
  listMocks,
  listProjects,
  updateAsset,
  updateFolder,
  updateMock,
  updateProject,
} from "./repositories.js";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
);

const migrationsTable = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at BIGINT NOT NULL
)`;

export function isPostgresUrl(databaseUrl: string): boolean {
  return databaseUrl.startsWith("postgres");
}

export function databaseFilePath(databaseUrl: string): string {
  if (isPostgresUrl(databaseUrl)) {
    throw new Error("PostgreSQL URLs are not a SQLite file path");
  }
  if (!databaseUrl.startsWith("sqlite://")) {
    return databaseUrl;
  }
  const rest = databaseUrl.slice("sqlite://".length);
  if (/^\/[A-Za-z]:[\\/]/.test(rest)) {
    return rest.slice(1);
  }
  return rest;
}

export type AppDatabase = {
  orm: Kysely<Schema>;
  sqlite?: Database.Database;
  ping(): Promise<void>;
  close(): void | Promise<void>;
};

export function openDatabase(databaseUrl: string): AppDatabase & {
  sqlite: Database.Database;
  close(): void;
} {
  if (isPostgresUrl(databaseUrl)) {
    throw new Error("PostgreSQL URLs require openDatabaseAsync");
  }
  const filePath = databaseFilePath(databaseUrl);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  migrateSqlite(sqlite);
  const orm = new Kysely<Schema>({
    dialect: new SqliteDialect({ database: sqlite }),
  });
  return {
    orm,
    sqlite,
    async ping() {
      await sql`select 1`.execute(orm);
    },
    close() {
      sqlite.close();
    },
  };
}

export async function openDatabaseAsync(
  databaseUrl: string,
  options?: { schema?: string },
): Promise<AppDatabase> {
  if (isPostgresUrl(databaseUrl)) {
    return openPostgres(databaseUrl, options?.schema);
  }
  if (options?.schema !== undefined) {
    throw new Error("schema is only supported for postgres");
  }
  return openDatabase(databaseUrl);
}

export async function openEphemeralPostgres(adminUrl: string): Promise<AppDatabase> {
  if (!isPostgresUrl(adminUrl)) {
    throw new Error("openEphemeralPostgres requires a postgres URL");
  }
  const schema = `t${randomBytes(8).toString("hex")}`;
  const admin = newPool(adminUrl, 1);
  try {
    await admin.query(`create schema ${schema}`);
  } finally {
    await admin.end();
  }
  try {
    const db = await openPostgres(adminUrl, schema);
    return {
      orm: db.orm,
      ping: () => db.ping(),
      async close() {
        await db.close();
        await dropSchema(adminUrl, schema);
      },
    };
  } catch (error) {
    await dropSchema(adminUrl, schema);
    throw error;
  }
}

function newPool(databaseUrl: string, max: number, schema?: string): Pool {
  if (schema !== undefined) {
    assertSchemaName(schema);
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    max,
    connectionTimeoutMillis: 5000,
    options: schema === undefined ? undefined : `-c search_path=${schema}`,
  });
  pool.on("error", (error: Error) => {
    console.error("postgres pool error", error);
  });
  return pool;
}

function assertSchemaName(schema: string): void {
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) {
    throw new Error("invalid postgres schema name");
  }
}

async function dropSchema(adminUrl: string, schema: string): Promise<void> {
  assertSchemaName(schema);
  const pool = newPool(adminUrl, 1);
  try {
    await pool.query(`drop schema if exists ${schema} cascade`);
  } finally {
    await pool.end();
  }
}

async function openPostgres(databaseUrl: string, schema?: string): Promise<AppDatabase> {
  const pool = newPool(databaseUrl, 10, schema);
  try {
    const client = await pool.connect();
    try {
      await migratePostgres(client, schema);
    } finally {
      client.release();
    }
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
  const orm = new Kysely<Schema>({
    dialect: new PostgresDialect({ pool }),
  });
  return {
    orm,
    async ping() {
      await sql`select 1`.execute(orm);
    },
    close() {
      return pool.end();
    },
  };
}

function migrationFiles(): string[] {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`migrations directory not found: ${migrationsDir}`);
  }
  return fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

function readMigration(file: string): string {
  return fs.readFileSync(path.join(migrationsDir, file), "utf8");
}

function migrateSqlite(sqlite: Database.Database): void {
  sqlite.exec(migrationsTable);
  const applied = new Set(
    (sqlite.prepare("SELECT id FROM schema_migrations").all() as { id: string }[]).map(
      (row) => row.id,
    ),
  );
  const insert = sqlite.prepare(
    "INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)",
  );
  for (const file of migrationFiles()) {
    if (applied.has(file)) {
      continue;
    }
    const script = readMigration(file);
    sqlite.transaction(() => {
      sqlite.exec(script);
      insert.run(file, Date.now());
    })();
  }
}

async function migratePostgres(client: PoolClient, schema?: string): Promise<void> {
  if (schema !== undefined) {
    assertSchemaName(schema);
    await client.query(`set search_path to ${schema}`);
  }
  await client.query(migrationsTable);
  const appliedRows = await client.query<{ id: string }>("SELECT id FROM schema_migrations");
  const applied = new Set(appliedRows.rows.map((row) => row.id));
  for (const file of migrationFiles()) {
    if (applied.has(file)) {
      continue;
    }
    await client.query("BEGIN");
    try {
      for (const statement of sqlStatements(readMigration(file))) {
        await client.query(statement);
      }
      await client.query("INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2)", [
        file,
        Date.now(),
      ]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
}

function sqlStatements(script: string): string[] {
  // shortcut: splits on ';', upgrade if a migration string contains a semicolon
  return script
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}
