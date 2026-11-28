import { randomUUID } from "node:crypto";
import { insertAudit, type AppDatabase } from "@mockrathon/db";
import type { FastifyRequest } from "fastify";
import { actorOf, type Actor } from "./access.js";

const SECRET = /password|secret|token|authorization|api[_-]?key|hash|credential/i;

export async function recordAudit(
  db: AppDatabase,
  request: FastifyRequest,
  entry: {
    action: string;
    entityType: string;
    entityId?: string | null;
    projectId?: string | null;
    metadata?: Record<string, unknown> | null;
  },
): Promise<void> {
  const actor = actorOf(request);
  await insertAudit(db.orm, {
    id: randomUUID(),
    actor_user_id: actor?.user.id ?? null,
    project_id: entry.projectId ?? null,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    metadata_json: entry.metadata == null ? null : JSON.stringify(redact(entry.metadata)),
    created_at: Date.now(),
  });
}

export function managedProjectIds(actor: Actor): "all" | string[] {
  if (actor.apiKey === undefined && actor.user.is_system_admin === 1) {
    return "all";
  }
  return actor.memberships
    .filter((item) => item.role === "owner" || item.role === "admin")
    .filter((item) => actor.apiKey?.projectId == null || actor.apiKey.projectId === item.projectId)
    .map((item) => item.projectId);
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redact(item));
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = SECRET.test(key) ? "[redacted]" : redact(item);
    }
    return out;
  }
  return value;
}
