import { type Kysely } from "kysely";
import type { RequestLogsTable, Schema } from "./schema.js";

export const REQUEST_LOG_RETENTION_DAYS = 14;
export const REQUEST_LOG_PREVIEW_CHARS = 4096;
const PRUNE_BATCH = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function appendRequestLog(
  db: Kysely<Schema>,
  row: RequestLogsTable,
): Promise<void> {
  await db.insertInto("request_logs").values(row).execute();
}

export async function listRequestLogs(
  db: Kysely<Schema>,
  projectId: string,
  options: { limit: number; before?: { receivedAt: number; id: string } },
): Promise<RequestLogsTable[]> {
  let query = db
    .selectFrom("request_logs")
    .selectAll()
    .where("project_id", "=", projectId);
  const before = options.before;
  if (before !== undefined) {
    query = query.where((eb) =>
      eb.or([
        eb("received_at", "<", before.receivedAt),
        eb.and([eb("received_at", "=", before.receivedAt), eb("id", "<", before.id)]),
      ]),
    );
  }
  return query
    .orderBy("received_at", "desc")
    .orderBy("id", "desc")
    .limit(options.limit)
    .execute();
}

export async function requestLogPreviewChars(db: Kysely<Schema>): Promise<number> {
  return readSettingInt(db, "request_log_preview_chars", REQUEST_LOG_PREVIEW_CHARS, 1, 100_000);
}

export async function pruneRequestLogs(db: Kysely<Schema>, now = Date.now()): Promise<number> {
  const fallback = await readSettingInt(
    db,
    "request_log_retention_days",
    REQUEST_LOG_RETENTION_DAYS,
    0,
    3650,
  );
  const projects = await db.selectFrom("projects").select(["id", "settings_json"]).execute();
  let deleted = 0;
  for (const project of projects) {
    const days = projectRetentionDays(project.settings_json) ?? fallback;
    deleted += await deleteOlderThan(db, project.id, now - days * DAY_MS);
  }
  return deleted;
}

function projectRetentionDays(settingsJson: string): number | undefined {
  try {
    const parsed: unknown = JSON.parse(settingsJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return undefined;
    }
    const value = (parsed as Record<string, unknown>).request_log_retention_days;
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3650) {
      return value;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function deleteOlderThan(
  db: Kysely<Schema>,
  projectId: string,
  cutoff: number,
): Promise<number> {
  let deleted = 0;
  for (;;) {
    const rows = await db
      .selectFrom("request_logs")
      .select("id")
      .where("project_id", "=", projectId)
      .where("received_at", "<", cutoff)
      .limit(PRUNE_BATCH)
      .execute();
    if (rows.length === 0) {
      return deleted;
    }
    await db
      .deleteFrom("request_logs")
      .where(
        "id",
        "in",
        rows.map((row) => row.id),
      )
      .execute();
    deleted += rows.length;
    if (rows.length < PRUNE_BATCH) {
      return deleted;
    }
  }
}

async function readSettingInt(
  db: Kysely<Schema>,
  key: string,
  fallback: number,
  min: number,
  max: number,
): Promise<number> {
  const row = await db
    .selectFrom("settings")
    .select("value_json")
    .where("key", "=", key)
    .executeTakeFirst();
  if (row === undefined) {
    return fallback;
  }
  try {
    const value: unknown = JSON.parse(row.value_json);
    if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) {
      return value;
    }
  } catch {
    return fallback;
  }
  return fallback;
}
