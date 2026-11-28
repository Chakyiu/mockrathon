import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect, sql } from "kysely";
import type { Schema } from "./schema.js";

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
  updateFolder,
  updateMock,
  updateProject,
} from "./repositories.js";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
);

export function databaseFilePath(databaseUrl: string): string {
  if (
    databaseUrl.startsWith("postgres://") ||
    databaseUrl.startsWith("postgresql://")
  ) {
    throw new Error("PostgreSQL URLs are not supported in this build");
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
  sqlite: Database.Database;
  ping(): Promise<void>;
  close(): void;
};

export function openDatabase(databaseUrl: string): AppDatabase {
  const filePath = databaseFilePath(databaseUrl);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  migrate(sqlite);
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

function migrate(sqlite: Database.Database): void {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`);
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`migrations directory not found: ${migrationsDir}`);
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const applied = new Set(
    (
      sqlite.prepare("SELECT id FROM schema_migrations").all() as { id: string }[]
    ).map((row) => row.id),
  );
  const insert = sqlite.prepare(
    "INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)",
  );
  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }
    const script = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    sqlite.transaction(() => {
      sqlite.exec(script);
      insert.run(file, Date.now());
    })();
  }
}
