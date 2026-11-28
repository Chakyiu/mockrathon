import { createHash, timingSafeEqual } from "node:crypto";

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

export function sha256Hex(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function anyEqual(candidates: readonly string[], presented: string): boolean {
  let matched = false;
  for (const candidate of candidates) {
    matched = safeEqual(candidate, presented) || matched;
  }
  return matched;
}
