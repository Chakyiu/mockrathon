import { parseUuid } from "@mockrathon/shared";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import { getProject, listRequestLogs, type AppDatabase } from "@mockrathon/db";
import { subscribeTraffic, toRequestLog } from "../traffic.js";
import { findProject, invalid, missing } from "./resources.js";

// shortcut: no platform auth until M7. The history route and the tail use the same open control API.
export function registerLogRoutes(app: FastifyInstance, db: AppDatabase): void {
  void app.register(async (instance) => {
    await instance.register(websocket);
    instance.get<{ Params: { projectId: string }; Querystring: { limit?: string; cursor?: string } }>(
      "/api/projects/:projectId/request-logs",
      async (request, reply) => {
        const project = await findProject(db, request.params.projectId);
        if (project === undefined) {
          return missing(reply);
        }
        const limit = readLimit(request.query.limit);
        if (limit === undefined) {
          return invalid(reply, "invalid limit");
        }
        const cursor = request.query.cursor;
        if (cursor !== undefined && typeof cursor !== "string") {
          return invalid(reply, "invalid cursor");
        }
        const before = cursor === undefined ? undefined : decodeCursor(cursor);
        if (cursor !== undefined && before === undefined) {
          return invalid(reply, "invalid cursor");
        }
        const rows = await listRequestLogs(db.orm, project.id, { limit: limit + 1, before });
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: page.map(toRequestLog),
          next_cursor: rows.length > limit && last !== undefined ? encodeCursor(last) : null,
        };
      },
    );
    instance.get<{ Params: { projectId: string } }>(
      "/ws/projects/:projectId/traffic",
      { websocket: true },
      (socket, request) => {
        const projectId = parseUuid(request.params.projectId);
        if (projectId === undefined) {
          socket.close(1008, "not_found");
          return;
        }
        const stop = subscribeTraffic(projectId, (event) => {
          if (socket.readyState !== 1) {
            return;
          }
          try {
            socket.send(JSON.stringify(event));
          } catch {
            stop();
          }
        });
        socket.on("close", stop);
        socket.on("error", stop);
        void getProject(db.orm, projectId).then(
          (project) => {
            if (project === undefined && socket.readyState === 1) {
              stop();
              socket.close(1008, "not_found");
            }
          },
          () => {
            stop();
            if (socket.readyState === 1) {
              socket.close(1011, "error");
            }
          },
        );
      },
    );
  });
}

function readLimit(value: unknown): number | undefined {
  if (value === undefined) {
    return 50;
  }
  if (typeof value !== "string" || !/^[0-9]+$/.test(value)) {
    return undefined;
  }
  const limit = Number(value);
  if (limit < 1 || limit > 100) {
    return undefined;
  }
  return limit;
}

function encodeCursor(row: { received_at: number; id: string }): string {
  return Buffer.from(`${row.received_at}\n${row.id}`, "utf8").toString("base64url");
}

function decodeCursor(value: string): { receivedAt: number; id: string } | undefined {
  const text = Buffer.from(value, "base64url").toString("utf8");
  const split = text.indexOf("\n");
  if (split < 1) {
    return undefined;
  }
  const receivedAt = Number(text.slice(0, split));
  const id = parseUuid(text.slice(split + 1));
  if (!Number.isInteger(receivedAt) || id === undefined) {
    return undefined;
  }
  return { receivedAt, id };
}
