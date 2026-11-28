export const SCRIPT_TIMEOUT_MS_DEFAULT = 250;
export const SCRIPT_TIMEOUT_MS_MAX = 2_000;
export const SCRIPT_MEMORY_MB_DEFAULT = 16;
export const SCRIPT_MEMORY_MB_MAX = 64;
export const SCRIPT_MEMORY_MB_MIN = 8;
export const SCRIPT_BODY_MAX_BYTES = 1024 * 1024;
// Keep in step with script_source on the control schema.
export const SCRIPT_SOURCE_MAX_CHARS = 100_000;

export function clampTimeout(
  value: unknown,
  fallback = SCRIPT_TIMEOUT_MS_DEFAULT,
  max = SCRIPT_TIMEOUT_MS_MAX,
): number {
  return clamp(value, fallback, 1, max);
}

export function clampMemory(
  value: unknown,
  fallback = SCRIPT_MEMORY_MB_DEFAULT,
  max = SCRIPT_MEMORY_MB_MAX,
): number {
  return clamp(value, fallback, SCRIPT_MEMORY_MB_MIN, max);
}

export function scriptLimits(
  settingsJson: string,
  caps?: { timeoutDefault: number; timeoutMax: number; memoryDefault: number; memoryMax: number },
): { timeoutMs: number; memoryMb: number } {
  let record: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(settingsJson);
    if (isRecord(parsed)) {
      record = parsed;
    }
  } catch {
    record = {};
  }
  return {
    timeoutMs: clampTimeout(record.script_timeout_ms, caps?.timeoutDefault, caps?.timeoutMax),
    memoryMb: clampMemory(record.script_memory_mb, caps?.memoryDefault, caps?.memoryMax),
  };
}

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
