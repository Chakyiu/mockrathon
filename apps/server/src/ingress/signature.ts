import { createHmac } from "node:crypto";
import { sha256Hex } from "./secrets.js";

// METHOD + "\n" + PATH + "\n" + hex(sha256(body)). PATH includes /p/{slug}.
export function signatureHex(secret: string, method: string, path: string, body: Buffer): string {
  const canonical = `${method.toUpperCase()}\n${path}\n${sha256Hex(body)}`;
  return createHmac("sha256", secret).update(canonical).digest("hex");
}
