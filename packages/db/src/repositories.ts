import { type Kysely } from "kysely";
import type { AssetsTable, FoldersTable, MocksTable, ProjectsTable, Schema } from "./schema.js";

export async function insertProject(
  db: Kysely<Schema>,
  row: ProjectsTable,
): Promise<ProjectsTable> {
  await db.insertInto("projects").values(row).execute();
  return row;
}

export function listProjects(db: Kysely<Schema>): Promise<ProjectsTable[]> {
  return db
    .selectFrom("projects")
    .selectAll()
    .orderBy("created_at", "asc")
    .execute();
}

export function getProject(
  db: Kysely<Schema>,
  id: string,
): Promise<ProjectsTable | undefined> {
  return db
    .selectFrom("projects")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirst();
}

export function getProjectBySlug(
  db: Kysely<Schema>,
  slug: string,
): Promise<ProjectsTable | undefined> {
  return db
    .selectFrom("projects")
    .selectAll()
    .where("slug", "=", slug)
    .executeTakeFirst();
}

export async function updateProject(
  db: Kysely<Schema>,
  id: string,
  patch: Partial<Omit<ProjectsTable, "id" | "created_at">>,
): Promise<ProjectsTable | undefined> {
  const result = await db
    .updateTable("projects")
    .set(patch)
    .where("id", "=", id)
    .executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    return undefined;
  }
  return getProject(db, id);
}

export async function deleteProject(
  db: Kysely<Schema>,
  id: string,
): Promise<boolean> {
  const result = await db
    .deleteFrom("projects")
    .where("id", "=", id)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}

export async function insertAsset(
  db: Kysely<Schema>,
  row: AssetsTable,
): Promise<AssetsTable> {
  await db.insertInto("assets").values(row).execute();
  return row;
}

export function listAssets(
  db: Kysely<Schema>,
  projectId: string,
): Promise<AssetsTable[]> {
  return db
    .selectFrom("assets")
    .selectAll()
    .where("project_id", "=", projectId)
    .orderBy("created_at", "desc")
    .execute();
}

export function listAssetUsers(
  db: Kysely<Schema>,
  projectId: string,
  assetId: string,
): Promise<{ method: string; path_template: string }[]> {
  return db
    .selectFrom("mocks")
    .select(["method", "path_template"])
    .where("project_id", "=", projectId)
    .where("asset_id", "=", assetId)
    .execute();
}

export async function updateAsset(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
  patch: Partial<Omit<AssetsTable, "id" | "project_id" | "created_at">>,
): Promise<AssetsTable | undefined> {
  const result = await db
    .updateTable("assets")
    .set(patch)
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    return undefined;
  }
  return getAsset(db, projectId, id);
}

export async function deleteAsset(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<boolean> {
  const result = await db
    .deleteFrom("assets")
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}

export function getAsset(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<AssetsTable | undefined> {
  return db
    .selectFrom("assets")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
}

export async function insertMock(
  db: Kysely<Schema>,
  row: MocksTable,
): Promise<MocksTable> {
  await db.insertInto("mocks").values(row).execute();
  return row;
}

export function listMocks(
  db: Kysely<Schema>,
  projectId: string,
): Promise<MocksTable[]> {
  return db
    .selectFrom("mocks")
    .selectAll()
    .where("project_id", "=", projectId)
    .orderBy("created_at", "asc")
    .execute();
}

export function getMock(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<MocksTable | undefined> {
  return db
    .selectFrom("mocks")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
}

export function listMatchCandidates(
  db: Kysely<Schema>,
  projectId: string,
): Promise<MocksTable[]> {
  return db
    .selectFrom("mocks")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("enabled", "=", 1)
    .where("case_enabled", "=", 1)
    .execute();
}

export async function updateMock(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
  patch: Partial<Omit<MocksTable, "id" | "project_id" | "created_at">>,
): Promise<MocksTable | undefined> {
  const result = await db
    .updateTable("mocks")
    .set(patch)
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    return undefined;
  }
  return getMock(db, projectId, id);
}

export async function deleteMock(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const existing = await trx
      .selectFrom("mocks")
      .select("id")
      .where("project_id", "=", projectId)
      .where("id", "=", id)
      .executeTakeFirst();
    if (existing === undefined) {
      return false;
    }
    // auth_profiles.mock_id is not a foreign key; the mock's auth_profile_id is.
    await trx
      .updateTable("mocks")
      .set({ auth_profile_id: null })
      .where("project_id", "=", projectId)
      .where("id", "=", id)
      .execute();
    await trx
      .deleteFrom("auth_profiles")
      .where("project_id", "=", projectId)
      .where("mock_id", "=", id)
      .execute();
    const result = await trx
      .deleteFrom("mocks")
      .where("project_id", "=", projectId)
      .where("id", "=", id)
      .executeTakeFirst();
    return result.numDeletedRows > 0n;
  });
}

export async function insertFolder(
  db: Kysely<Schema>,
  row: FoldersTable,
): Promise<FoldersTable> {
  await db.insertInto("folders").values(row).execute();
  return row;
}

export function listFolders(
  db: Kysely<Schema>,
  projectId: string,
): Promise<FoldersTable[]> {
  return db
    .selectFrom("folders")
    .selectAll()
    .where("project_id", "=", projectId)
    .orderBy("position", "asc")
    .orderBy("name", "asc")
    .execute();
}

export function getFolder(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<FoldersTable | undefined> {
  return db
    .selectFrom("folders")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
}

export async function updateFolder(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
  patch: Partial<Omit<FoldersTable, "id" | "project_id" | "created_at">>,
): Promise<FoldersTable | undefined> {
  const result = await db
    .updateTable("folders")
    .set(patch)
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    return undefined;
  }
  return getFolder(db, projectId, id);
}

export async function deleteFolder(
  db: Kysely<Schema>,
  projectId: string,
  id: string,
): Promise<boolean> {
  const result = await db
    .deleteFrom("folders")
    .where("project_id", "=", projectId)
    .where("id", "=", id)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}
