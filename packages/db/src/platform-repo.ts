import { type Kysely } from "kysely";
import type {
  PlatformApiKeysTable,
  ProjectMembersTable,
  Schema,
  SessionsTable,
  SettingsTable,
  UsersTable,
} from "./schema.js";

export async function countUsers(db: Kysely<Schema>): Promise<number> {
  const row = await db
    .selectFrom("users")
    .select((eb) => eb.fn.countAll<number>().as("count"))
    .executeTakeFirst();
  return Number(row?.count ?? 0);
}

export async function insertUser(db: Kysely<Schema>, row: UsersTable): Promise<UsersTable> {
  await db.insertInto("users").values(row).execute();
  return row;
}

export function getUser(db: Kysely<Schema>, id: string): Promise<UsersTable | undefined> {
  return db.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst();
}

export function getUserByEmail(
  db: Kysely<Schema>,
  email: string,
): Promise<UsersTable | undefined> {
  return db.selectFrom("users").selectAll().where("email", "=", email).executeTakeFirst();
}

export function listUsers(db: Kysely<Schema>): Promise<UsersTable[]> {
  return db.selectFrom("users").selectAll().orderBy("created_at", "asc").execute();
}

export async function updateUser(
  db: Kysely<Schema>,
  id: string,
  patch: Partial<Omit<UsersTable, "id" | "created_at">>,
): Promise<UsersTable | undefined> {
  const result = await db.updateTable("users").set(patch).where("id", "=", id).executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    return undefined;
  }
  return getUser(db, id);
}

export function countActiveSystemAdmins(db: Kysely<Schema>): Promise<number> {
  return db
    .selectFrom("users")
    .select("id")
    .where("is_system_admin", "=", 1)
    .where("disabled_at", "is", null)
    .execute()
    .then((rows) => rows.length);
}

export async function insertSession(
  db: Kysely<Schema>,
  row: SessionsTable,
): Promise<SessionsTable> {
  await db.insertInto("sessions").values(row).execute();
  return row;
}

export function getSessionByHash(
  db: Kysely<Schema>,
  tokenHash: string,
): Promise<SessionsTable | undefined> {
  return db
    .selectFrom("sessions")
    .selectAll()
    .where("token_hash", "=", tokenHash)
    .executeTakeFirst();
}

export async function deleteSession(db: Kysely<Schema>, id: string): Promise<void> {
  await db.deleteFrom("sessions").where("id", "=", id).execute();
}

export async function deleteSessionsForUser(db: Kysely<Schema>, userId: string): Promise<void> {
  await db.deleteFrom("sessions").where("user_id", "=", userId).execute();
}

export async function insertMember(
  db: Kysely<Schema>,
  row: ProjectMembersTable,
): Promise<ProjectMembersTable> {
  await db.insertInto("project_members").values(row).execute();
  return row;
}

export function listMembers(
  db: Kysely<Schema>,
  projectId: string,
): Promise<ProjectMembersTable[]> {
  return db
    .selectFrom("project_members")
    .selectAll()
    .where("project_id", "=", projectId)
    .orderBy("created_at", "asc")
    .execute();
}

export function listMembershipsForUser(
  db: Kysely<Schema>,
  userId: string,
): Promise<ProjectMembersTable[]> {
  return db
    .selectFrom("project_members")
    .selectAll()
    .where("user_id", "=", userId)
    .execute();
}

export function getMember(
  db: Kysely<Schema>,
  projectId: string,
  userId: string,
): Promise<ProjectMembersTable | undefined> {
  return db
    .selectFrom("project_members")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
}

export async function updateMemberRole(
  db: Kysely<Schema>,
  projectId: string,
  userId: string,
  role: string,
): Promise<boolean> {
  const result = await db
    .updateTable("project_members")
    .set({ role })
    .where("project_id", "=", projectId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}

export async function deleteMember(
  db: Kysely<Schema>,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const result = await db
    .deleteFrom("project_members")
    .where("project_id", "=", projectId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}

export async function insertApiKey(
  db: Kysely<Schema>,
  row: PlatformApiKeysTable,
): Promise<PlatformApiKeysTable> {
  await db.insertInto("platform_api_keys").values(row).execute();
  return row;
}

export function getApiKeyByHash(
  db: Kysely<Schema>,
  keyHash: string,
): Promise<PlatformApiKeysTable | undefined> {
  return db
    .selectFrom("platform_api_keys")
    .selectAll()
    .where("key_hash", "=", keyHash)
    .executeTakeFirst();
}

export function listApiKeys(db: Kysely<Schema>): Promise<PlatformApiKeysTable[]> {
  return db
    .selectFrom("platform_api_keys")
    .selectAll()
    .orderBy("created_at", "desc")
    .execute();
}

export async function revokeApiKey(
  db: Kysely<Schema>,
  id: string,
  revokedAt: number,
): Promise<PlatformApiKeysTable | undefined> {
  const existing = await db
    .selectFrom("platform_api_keys")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirst();
  if (existing === undefined) {
    return undefined;
  }
  if (existing.revoked_at === null) {
    await db
      .updateTable("platform_api_keys")
      .set({ revoked_at: revokedAt })
      .where("id", "=", id)
      .execute();
    return { ...existing, revoked_at: revokedAt };
  }
  return existing;
}

export async function touchApiKey(
  db: Kysely<Schema>,
  id: string,
  lastUsedAt: number,
): Promise<void> {
  await db
    .updateTable("platform_api_keys")
    .set({ last_used_at: lastUsedAt })
    .where("id", "=", id)
    .execute();
}

export function listSettings(db: Kysely<Schema>): Promise<SettingsTable[]> {
  return db.selectFrom("settings").selectAll().execute();
}

export async function writeSetting(
  db: Kysely<Schema>,
  key: string,
  value: unknown,
  updatedAt: number,
): Promise<void> {
  const valueJson = JSON.stringify(value);
  await db
    .insertInto("settings")
    .values({ key, value_json: valueJson, updated_at: updatedAt })
    .onConflict((oc) =>
      oc.column("key").doUpdateSet({ value_json: valueJson, updated_at: updatedAt }),
    )
    .execute();
}
