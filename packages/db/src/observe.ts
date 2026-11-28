import { type Kysely, sql } from "kysely";
import type { AuditLogsTable, Schema } from "./schema.js";

export type AuditQuery = {
  projectIds: "all" | readonly string[];
  projectId?: string;
  actorUserId?: string;
  action?: string;
  from?: number;
  to?: number;
  limit: number;
};

export type AuditListRow = {
  id: string;
  actor_user_id: string | null;
  actor_display_name: string | null;
  project_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata_json: string | null;
  created_at: number;
};

export async function insertAudit(db: Kysely<Schema>, row: AuditLogsTable): Promise<void> {
  await db.insertInto("audit_logs").values(row).execute();
}

export async function listAuditLogs(db: Kysely<Schema>, query: AuditQuery): Promise<AuditListRow[]> {
  if (query.projectId === undefined && query.projectIds !== "all" && query.projectIds.length === 0) {
    return [];
  }
  let rows = db
    .selectFrom("audit_logs")
    .leftJoin("users", "users.id", "audit_logs.actor_user_id")
    .select([
      "audit_logs.id",
      "audit_logs.actor_user_id",
      "audit_logs.project_id",
      "audit_logs.action",
      "audit_logs.entity_type",
      "audit_logs.entity_id",
      "audit_logs.metadata_json",
      "audit_logs.created_at",
      "users.display_name",
    ])
    .orderBy("audit_logs.created_at", "desc")
    .orderBy("audit_logs.id", "desc")
    .limit(query.limit);
  if (query.projectId !== undefined) {
    rows = rows.where("audit_logs.project_id", "=", query.projectId);
  } else if (query.projectIds !== "all") {
    rows = rows.where("audit_logs.project_id", "in", query.projectIds);
  }
  if (query.actorUserId !== undefined) {
    rows = rows.where("audit_logs.actor_user_id", "=", query.actorUserId);
  }
  if (query.action !== undefined) {
    rows = rows.where("audit_logs.action", "=", query.action);
  }
  if (query.from !== undefined) {
    rows = rows.where("audit_logs.created_at", ">=", query.from);
  }
  if (query.to !== undefined) {
    rows = rows.where("audit_logs.created_at", "<=", query.to);
  }
  const listed = await rows.execute();
  return listed.map((row) => ({
    id: row.id,
    actor_user_id: row.actor_user_id,
    actor_display_name: row.display_name,
    project_id: row.project_id,
    action: row.action,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    metadata_json: row.metadata_json,
    created_at: row.created_at,
  }));
}

export type RequestSummary = {
  count: number;
  matched: number;
  unmatched: number;
  script_stops: number;
  mean_duration_ms: number | null;
  status_2xx: number;
  status_3xx: number;
  status_4xx: number;
  status_5xx: number;
  busiest: { method: string; path: string; project_id: string; count: number }[];
};

export async function summarizeRequests(
  db: Kysely<Schema>,
  since: number,
  projectIds: "all" | readonly string[],
): Promise<RequestSummary> {
  const empty: RequestSummary = {
    count: 0,
    matched: 0,
    unmatched: 0,
    script_stops: 0,
    mean_duration_ms: null,
    status_2xx: 0,
    status_3xx: 0,
    status_4xx: 0,
    status_5xx: 0,
    busiest: [],
  };
  if (projectIds !== "all" && projectIds.length === 0) {
    return empty;
  }
  let totals = db
    .selectFrom("request_logs")
    .select([
      sql<number>`count(*)`.as("count"),
      sql<number>`coalesce(sum(case when matched = 1 then 1 else 0 end), 0)`.as("matched"),
      sql<number>`coalesce(sum(case when matched = 0 then 1 else 0 end), 0)`.as("unmatched"),
      sql<number>`coalesce(sum(case when script_error is not null then 1 else 0 end), 0)`.as(
        "script_stops",
      ),
      sql<number | null>`avg(duration_ms)`.as("mean_duration_ms"),
      sql<number>`coalesce(sum(case when response_status >= 200 and response_status < 300 then 1 else 0 end), 0)`.as(
        "status_2xx",
      ),
      sql<number>`coalesce(sum(case when response_status >= 300 and response_status < 400 then 1 else 0 end), 0)`.as(
        "status_3xx",
      ),
      sql<number>`coalesce(sum(case when response_status >= 400 and response_status < 500 then 1 else 0 end), 0)`.as(
        "status_4xx",
      ),
      sql<number>`coalesce(sum(case when response_status >= 500 and response_status < 600 then 1 else 0 end), 0)`.as(
        "status_5xx",
      ),
    ])
    .where("received_at", ">=", since);
  let busiest = db
    .selectFrom("request_logs")
    .select(["method", "path", "project_id", sql<number>`count(*)`.as("hits")])
    .where("received_at", ">=", since)
    .groupBy(["method", "path", "project_id"])
    .orderBy(sql`count(*)`, "desc")
    .limit(5);
  if (projectIds !== "all") {
    totals = totals.where("project_id", "in", projectIds);
    busiest = busiest.where("project_id", "in", projectIds);
  }
  const [row, routes] = await Promise.all([totals.executeTakeFirst(), busiest.execute()]);
  return {
    count: num(row?.count),
    matched: num(row?.matched),
    unmatched: num(row?.unmatched),
    script_stops: num(row?.script_stops),
    mean_duration_ms: row?.count !== undefined && num(row.count) === 0 ? null : maybeNum(row?.mean_duration_ms),
    status_2xx: num(row?.status_2xx),
    status_3xx: num(row?.status_3xx),
    status_4xx: num(row?.status_4xx),
    status_5xx: num(row?.status_5xx),
    busiest: routes.map((route) => ({
      method: route.method,
      path: route.path,
      project_id: route.project_id,
      count: num(route.hits),
    })),
  };
}

function num(value: unknown): number {
  if (typeof value === "bigint") {
    return Number(value);
  }
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function maybeNum(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = num(value);
  return Number.isFinite(parsed) ? parsed : null;
}
