import { timingSafeEqual } from "crypto";
import { config } from "./config";

/**
 * Shared-secret check used by every entry point (orchestrator, status hub and
 * each MCP tool Lambda). Lambda Function URLs are public by default, so without
 * this any caller could invoke triggerAutoSync or deleteMemory directly.
 */

export type AuthResult =
  | { ok: true }
  | { ok: false; statusCode: 401 | 403 | 500; error: string; message: string };

export function getHeader(headers: Record<string, string | undefined> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function checkApiKey(headers: Record<string, string | undefined> | undefined): AuthResult {
  const expected = config.INTERNAL_KEY;

  if (!expected) {
    // Local mock runs need no key. Anything touching real systems fails closed.
    if (config.USE_MOCKS) return { ok: true };
    return {
      ok: false,
      statusCode: 500,
      error: "Internal Configuration Error",
      message: "INTERNAL_KEY is not configured. Requests are blocked for safety.",
    };
  }

  const provided = getHeader(headers, "x-api-key");
  if (!provided || !safeEqual(provided, expected)) {
    return {
      ok: false,
      statusCode: 403,
      error: "Forbidden",
      message: "Missing or invalid x-api-key header.",
    };
  }
  return { ok: true };
}
