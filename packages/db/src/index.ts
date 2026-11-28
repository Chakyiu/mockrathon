import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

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

export function openDatabase(databaseUrl: string): Database.Database {
  const filePath = databaseFilePath(databaseUrl);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  return db;
}
