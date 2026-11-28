import {
  listSettings,
  REQUEST_LOG_PREVIEW_CHARS,
  REQUEST_LOG_RETENTION_DAYS,
  writeSetting,
  type AppDatabase,
} from "@mockrathon/db";
import { DEFAULT_MAX_ASSET_BYTES, DEFAULT_MAX_MATCH_BODY_BYTES, HARD_MAX_MATCH_BODY_BYTES } from "@mockrathon/shared";
import {
  SCRIPT_MEMORY_MB_DEFAULT,
  SCRIPT_MEMORY_MB_MAX,
  SCRIPT_MEMORY_MB_MIN,
  SCRIPT_TIMEOUT_MS_DEFAULT,
  SCRIPT_TIMEOUT_MS_MAX,
} from "../sandbox/limits.js";

export type InstallSettings = {
  script_timeout_ms_default: number;
  script_timeout_ms_max: number;
  script_memory_mb_default: number;
  script_memory_mb_max: number;
  request_log_retention_days: number;
  request_log_preview_chars: number;
  max_match_body_bytes: number;
  max_asset_bytes: number;
};

const KEYS = [
  "script_timeout_ms_default",
  "script_timeout_ms_max",
  "script_memory_mb_default",
  "script_memory_mb_max",
  "request_log_retention_days",
  "request_log_preview_chars",
  "max_match_body_bytes",
  "max_asset_bytes",
] as const;

export type InstallKey = (typeof KEYS)[number];

export function defaultInstallSettings(): InstallSettings {
  return {
    script_timeout_ms_default: SCRIPT_TIMEOUT_MS_DEFAULT,
    script_timeout_ms_max: SCRIPT_TIMEOUT_MS_MAX,
    script_memory_mb_default: SCRIPT_MEMORY_MB_DEFAULT,
    script_memory_mb_max: SCRIPT_MEMORY_MB_MAX,
    request_log_retention_days: REQUEST_LOG_RETENTION_DAYS,
    request_log_preview_chars: REQUEST_LOG_PREVIEW_CHARS,
    max_match_body_bytes: DEFAULT_MAX_MATCH_BODY_BYTES,
    max_asset_bytes: DEFAULT_MAX_ASSET_BYTES,
  };
}

export async function loadInstallSettings(db: AppDatabase): Promise<InstallSettings> {
  const settings = defaultInstallSettings();
  const rows = await listSettings(db.orm);
  for (const row of rows) {
    if (!isInstallKey(row.key)) {
      continue;
    }
    const value = readJsonNumber(row.value_json);
    if (value !== undefined) {
      settings[row.key] = value;
    }
  }
  return clampSettings(settings);
}

export async function saveInstallSettings(
  db: AppDatabase,
  patch: Partial<InstallSettings>,
): Promise<{ ok: true; settings: InstallSettings } | { ok: false; message: string }> {
  const current = await loadInstallSettings(db);
  const next = { ...current, ...patch };
  const message = validateSettings(next);
  if (message !== undefined) {
    return { ok: false, message };
  }
  const now = Date.now();
  for (const key of KEYS) {
    if (patch[key] !== undefined) {
      await writeSetting(db.orm, key, next[key], now);
    }
  }
  return { ok: true, settings: next };
}

export function isInstallKey(key: string): key is InstallKey {
  return (KEYS as readonly string[]).includes(key);
}

function validateSettings(settings: InstallSettings): string | undefined {
  if (!inRange(settings.script_timeout_ms_max, 1, SCRIPT_TIMEOUT_MS_MAX)) {
    return `script timeout max must be from 1 to ${SCRIPT_TIMEOUT_MS_MAX}`;
  }
  if (!inRange(settings.script_timeout_ms_default, 1, settings.script_timeout_ms_max)) {
    return "script timeout default must be from 1 to the max";
  }
  if (!inRange(settings.script_memory_mb_max, SCRIPT_MEMORY_MB_MIN, SCRIPT_MEMORY_MB_MAX)) {
    return `script memory max must be from ${SCRIPT_MEMORY_MB_MIN} to ${SCRIPT_MEMORY_MB_MAX}`;
  }
  if (!inRange(settings.script_memory_mb_default, SCRIPT_MEMORY_MB_MIN, settings.script_memory_mb_max)) {
    return "script memory default must be from 8 to the max";
  }
  if (!inRange(settings.request_log_retention_days, 0, 3650)) {
    return "log retention must be from 0 to 3650 days";
  }
  if (!inRange(settings.request_log_preview_chars, 1, 100_000)) {
    return "log preview must be from 1 to 100000 characters";
  }
  if (!inRange(settings.max_match_body_bytes, 1, HARD_MAX_MATCH_BODY_BYTES)) {
    return `match body cap must be from 1 to ${HARD_MAX_MATCH_BODY_BYTES}`;
  }
  if (!inRange(settings.max_asset_bytes, 1, DEFAULT_MAX_ASSET_BYTES)) {
    return `upload cap must be from 1 to ${DEFAULT_MAX_ASSET_BYTES}`;
  }
  return undefined;
}

function clampSettings(settings: InstallSettings): InstallSettings {
  const fallback = defaultInstallSettings();
  return validateSettings(settings) === undefined ? settings : fallback;
}

function inRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function readJsonNumber(text: string): number | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "number" && Number.isInteger(value)) {
      return value;
    }
  } catch {
    return undefined;
  }
  return undefined;
}
