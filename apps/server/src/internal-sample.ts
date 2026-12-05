import { randomBytes } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { safeEqual } from "./ingress/secrets.js";

export const INTERNAL_SAMPLE_HEADER = "x-mockrathon-internal-sample";

const token = randomBytes(32).toString("base64url");

export function internalSampleToken(): string {
  return token;
}

export function claimInternalSample(request: FastifyRequest): boolean {
  const presented = request.headers[INTERNAL_SAMPLE_HEADER];
  const trusted = typeof presented === "string" && safeEqual(presented, token);
  if (trusted) {
    delete request.headers[INTERNAL_SAMPLE_HEADER];
  }
  return trusted;
}
