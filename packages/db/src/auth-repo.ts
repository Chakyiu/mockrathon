import { type Kysely } from "kysely";
import type { AuthProfilesTable, OauthClientsTable, OauthCodesTable, Schema } from "./schema.js";

export async function insertAuthProfile(
  db: Kysely<Schema>,
  row: AuthProfilesTable,
): Promise<AuthProfilesTable> {
  await db.insertInto("auth_profiles").values(row).execute();
  return row;
}

export function listAuthProfiles(
  db: Kysely<Schema>,
  projectId: string,
): Promise<AuthProfilesTable[]> {
  return db
    .selectFrom("auth_profiles")
    .selectAll()
    .where("project_id", "=", projectId)
    .orderBy("created_at", "asc")
    .execute();
}

export function getAuthProfile(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<AuthProfilesTable | undefined> {
  return db
    .selectFrom("auth_profiles")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
}

export function getDefaultAuthProfile(
  db: Kysely<Schema>,
  projectId: string,
): Promise<AuthProfilesTable | undefined> {
  return db
    .selectFrom("auth_profiles")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("mock_id", "is", null)
    .executeTakeFirst();
}

export async function updateAuthProfile(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
  patch: Partial<Pick<AuthProfilesTable, "name" | "kind" | "config_json" | "updated_at">>,
): Promise<AuthProfilesTable | undefined> {
  const result = await db
    .updateTable("auth_profiles")
    .set(patch)
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    return undefined;
  }
  return getAuthProfile(db, projectId, id);
}

export async function deleteAuthProfile(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const existing = await trx
      .selectFrom("auth_profiles")
      .select("id")
      .where("project_id", "=", projectId)
      .where("id", "=", id)
      .executeTakeFirst();
    if (existing === undefined) {
      return false;
    }
    await trx
      .updateTable("mocks")
      .set({ auth_mode: "inherit", auth_profile_id: null, updated_at: Date.now() })
      .where("project_id", "=", projectId)
      .where("auth_profile_id", "=", id)
      .execute();
    await trx
      .deleteFrom("auth_profiles")
      .where("project_id", "=", projectId)
      .where("id", "=", id)
      .execute();
    return true;
  });
}

export async function insertOauthClient(
  db: Kysely<Schema>,
  row: OauthClientsTable,
): Promise<OauthClientsTable> {
  await db.insertInto("oauth_clients").values(row).execute();
  return row;
}

export function listOauthClients(
  db: Kysely<Schema>,
  projectId: string,
): Promise<OauthClientsTable[]> {
  return db
    .selectFrom("oauth_clients")
    .selectAll()
    .where("project_id", "=", projectId)
    .orderBy("created_at", "asc")
    .execute();
}

export function getOauthClientByClientId(
  db: Kysely<Schema>,
  projectId: string,
  clientId: string,
): Promise<OauthClientsTable | undefined> {
  return db
    .selectFrom("oauth_clients")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("client_id", "=", clientId)
    .executeTakeFirst();
}

export async function deleteOauthClient(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<boolean> {
  const result = await db
    .deleteFrom("oauth_clients")
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}

export async function insertOauthCode(
  db: Kysely<Schema>,
  row: OauthCodesTable,
): Promise<void> {
  await db.insertInto("oauth_codes").values(row).execute();
}

// Deletes the row so a code can be exchanged once. Expired rows are discarded.
export async function takeOauthCode(
  db: Kysely<Schema>,
  codeHash: string,
  now: number,
): Promise<OauthCodesTable | undefined> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom("oauth_codes")
      .selectAll()
      .where("code_hash", "=", codeHash)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    const deleted = await trx
      .deleteFrom("oauth_codes")
      .where("code_hash", "=", codeHash)
      .executeTakeFirst();
    if (deleted.numDeletedRows !== 1n || row.expires_at <= now) {
      return undefined;
    }
    return row;
  });
}
