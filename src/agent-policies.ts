/**
 * agent-policies.ts — deterministic business rules and parsing helpers.
 *
 * Kept free of AWS clients so every rule here can be unit tested
 * (see tests/agent-policies.test.ts).
 */

import { TextBlock } from "@strands-agents/sdk";

// ── Gift items (defined in business-rules.ts, re-exported here) ──────────────

export { isGiftSku, hasZeroPrice } from "./business-rules";

// ── Change freeze ─────────────────────────────────────────────────────────────

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Automated syncs are frozen from Friday 16:00 until Monday 09:00 in the given timezone.
 */
export function isChangeFreezeActive(now: Date, timeZone: string): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);

  const day = WEEKDAYS.indexOf(parts.find(p => p.type === "weekday")?.value ?? "");
  const hour = Number(parts.find(p => p.type === "hour")?.value ?? "0");

  const isFridayEvening = day === 5 && hour >= 16;
  const isWeekend = day === 6 || day === 0;
  const isMondayMorning = day === 1 && hour < 9;
  return isFridayEvening || isWeekend || isMondayMorning;
}

// ── Transient-error detection (silent retry) ─────────────────────────────────

// Network and capacity blips only. Business errors such as
// ConsumerDatabaseTimeoutException are deliberately NOT matched: the agent
// handles those through queryGuide.
const TRANSIENT_PATTERNS: RegExp[] = [
  /HTTP[\W_]*(502|503|504|429)(?![0-9])/i,
  /\b(BAD GATEWAY|SERVICE UNAVAILABLE|GATEWAY TIMEOUT|TOO MANY REQUESTS)\b/i,
  /THROTTL/i,                                   // ThrottlingException, throttled
  /PROVISIONEDTHROUGHPUTEXCEEDED/i,
  /\b(ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN)\b/i,
  /SOCKET HANG UP/i,
  /REQUEST TIMED OUT/i,
  /MCP BRIDGE \S+ TIMEOUT/i,
];

const NON_RETRYABLE_PATTERNS: RegExp[] = [
  /OPERATIONAL_POLICY_ERROR/i,
  /GIFT_ITEM_POLICY/i,
  /COST_SAFETY_ERROR/i,
  /NOT ACCEPTABLE|HTTP[\W_]*406(?![0-9])/i,
  /HTTP[\W_]*40[13](?![0-9])/i,
];

export function isTransientError(message: string | undefined | null): boolean {
  if (!message) return false;
  if (NON_RETRYABLE_PATTERNS.some(p => p.test(message))) return false;
  return TRANSIENT_PATTERNS.some(p => p.test(message));
}

// ── Tool result helpers ──────────────────────────────────────────────────────

/** Concatenates all text carried by a Strands ToolResultBlock (TextBlock or JsonBlock). */
export function toolResultText(result: unknown): string {
  const content = (result as { content?: unknown[] } | undefined)?.content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: any) => {
      if (typeof block?.text === "string") return block.text;
      const nested = block?.json?.$value;
      if (Array.isArray(nested)) return nested.map((b: any) => (typeof b?.text === "string" ? b.text : "")).join("\n");
      if (block?.json !== undefined) return JSON.stringify(block.json);
      return "";
    })
    .join("\n");
}

/** Returns the first JSON object found in a tool result's text, or null. */
export function parseToolJson(result: unknown): Record<string, unknown> | null {
  for (const line of toolResultText(result).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // not JSON — keep looking
    }
  }
  return null;
}

/** Appends a note the model will read alongside the tool result. */
export function appendToToolResult(result: unknown, note: string): void {
  const content = (result as { content?: unknown[] } | undefined)?.content;
  if (Array.isArray(content)) content.push(new TextBlock(note));
}

// ── Summary parsing ──────────────────────────────────────────────────────────

export type FinalStatus = "SELLABLE" | "NOT_SELLABLE" | "ESCALATED" | "UNKNOWN";

export function extractFinalStatus(summary: string): FinalStatus {
  // 1. The system prompt requires an explicit "Final Status: X" line — trust it first.
  const explicit = [...summary.matchAll(/FINAL\s+STATUS\W*\s*(NOT_SELLABLE|SELLABLE|ESCALATED)\b/gi)];
  if (explicit.length > 0) {
    return explicit[explicit.length - 1][1].toUpperCase() as FinalStatus;
  }

  // 2. Fallback: whichever status keyword appears last.
  const s = summary.toUpperCase();
  const statuses: Array<{ key: FinalStatus; pattern: RegExp }> = [
    { key: "ESCALATED", pattern: /\bESCALATED\b/g },
    { key: "NOT_SELLABLE", pattern: /\bNOT_SELLABLE\b/g },
    { key: "SELLABLE", pattern: /\bSELLABLE\b/g },
  ];

  let latestIndex = -1;
  let finalStatus: FinalStatus = "UNKNOWN";
  for (const status of statuses) {
    const matches = [...s.matchAll(status.pattern)];
    const lastIdx = matches.length ? matches[matches.length - 1].index ?? -1 : -1;
    if (lastIdx > latestIndex) {
      latestIndex = lastIdx;
      finalStatus = status.key;
    }
  }
  return finalStatus;
}

export function extractErrorCodes(summary: string): string[] {
  const errorPattern = /\b(ERR_[A-Z0-9_]+|CONSUMERDATABASETIMEOUTEXCEPTION|PERSISTENT_DB_LOCK|OPERATIONAL_POLICY_ERROR)\b/gi;
  const matches = summary.match(errorPattern) ?? [];
  return [...new Set(matches.map(e => e.toUpperCase()))];
}
