import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isGiftSku,
  hasZeroPrice,
  isChangeFreezeActive,
  isTransientError,
  toolResultText,
  parseToolJson,
  appendToToolResult,
  extractFinalStatus,
  extractErrorCodes,
} from "../src/agent-policies";

test("isGiftSku recognises GFT- and SAMPLE- prefixes only", () => {
  assert.equal(isGiftSku("GFT-404"), true);
  assert.equal(isGiftSku("gft-404"), true);
  assert.equal(isGiftSku("SAMPLE-12"), true);
  assert.equal(isGiftSku("prod000"), false);
  assert.equal(isGiftSku("MYGFT-1"), false);
  assert.equal(isGiftSku(undefined), false);
});

test("hasZeroPrice reads the real pricing payload (authoritativePrice)", () => {
  assert.equal(hasZeroPrice({ productId: "GFT-404", authoritativePrice: 0 }), true);
  assert.equal(hasZeroPrice({ price: 0.0 }), true);
  assert.equal(hasZeroPrice({ authoritativePrice: 24.99 }), false);
  assert.equal(hasZeroPrice({ authoritativePrice: null }), false);
  assert.equal(hasZeroPrice(null), false);
});

test("change freeze: Friday 16:00 to Monday 09:00 in the configured timezone", () => {
  const tz = "America/New_York";
  // 2026-12-11 is a Friday. New York is UTC-5 in December.
  assert.equal(isChangeFreezeActive(new Date("2026-12-11T20:59:00Z"), tz), false, "Fri 15:59 ET");
  assert.equal(isChangeFreezeActive(new Date("2026-12-11T21:00:00Z"), tz), true, "Fri 16:00 ET");
  assert.equal(isChangeFreezeActive(new Date("2026-12-12T12:00:00Z"), tz), true, "Sat");
  assert.equal(isChangeFreezeActive(new Date("2026-12-13T23:00:00Z"), tz), true, "Sun");
  assert.equal(isChangeFreezeActive(new Date("2026-12-14T13:59:00Z"), tz), true, "Mon 08:59 ET");
  assert.equal(isChangeFreezeActive(new Date("2026-12-14T14:00:00Z"), tz), false, "Mon 09:00 ET");
  assert.equal(isChangeFreezeActive(new Date("2026-12-16T15:00:00Z"), tz), false, "Wed");
});

test("change freeze uses the timezone, not UTC", () => {
  // Saturday 02:00 UTC is still Friday 21:00 in New York (frozen) but already
  // Saturday in UTC; Monday 10:00 UTC is Monday 05:00 in New York (still frozen).
  assert.equal(isChangeFreezeActive(new Date("2026-12-14T10:00:00Z"), "America/New_York"), true);
  assert.equal(isChangeFreezeActive(new Date("2026-12-14T10:00:00Z"), "UTC"), false);
});

test("isTransientError matches network and throttling errors regardless of case", () => {
  for (const msg of [
    "Error POSTing to endpoint (HTTP 503): Service Unavailable",
    "HTTP_503_SERVICE_UNAVAILABLE: Upstream sync-bus is temporarily overwhelmed.",
    "ThrottlingException: Rate exceeded",
    "ProvisionedThroughputExceededException: The level of configured provisioned throughput",
    "connect ECONNRESET 10.0.0.1:443",
    "MCP error -32001: Request timed out",
    "HTTP 429 Too Many Requests",
  ]) {
    assert.equal(isTransientError(msg), true, msg);
  }
});

test("isTransientError does not retry business, policy or auth errors", () => {
  for (const msg of [
    "ConsumerDatabaseTimeoutException",
    "OPERATIONAL_POLICY_ERROR: Automated syncs are strictly forbidden",
    "GIFT_ITEM_POLICY: Price syncs are blocked",
    "Error POSTing to endpoint (HTTP 403): Forbidden",
    "HTTP 406 Not Acceptable",
    "Product prod503 not found",
    "",
  ]) {
    assert.equal(isTransientError(msg), false, msg);
  }
});

test("toolResultText and parseToolJson read TextBlock and JsonBlock results", () => {
  const textResult = { content: [{ text: '{"productId":"GFT-404","authoritativePrice":0}' }] };
  assert.deepEqual(parseToolJson(textResult), { productId: "GFT-404", authoritativePrice: 0 });

  const jsonResult = { content: [{ json: { $value: [{ type: "text", text: '{"inDLQ":true}' }] } }] };
  assert.equal(toolResultText(jsonResult), '{"inDLQ":true}');
  assert.deepEqual(parseToolJson(jsonResult), { inDLQ: true });

  assert.equal(parseToolJson({ content: [{ text: "not json" }] }), null);
});

test("appendToToolResult adds a text block the model will see", () => {
  const result = { content: [{ text: "{}" }] as any[] };
  appendToToolResult(result, "NOTE");
  assert.equal(result.content.length, 2);
  assert.equal(result.content[1].text, "NOTE");
});

test("extractFinalStatus prefers the explicit Final Status line", () => {
  assert.equal(extractFinalStatus("Escalated earlier... Final Status: SELLABLE"), "SELLABLE");
  assert.equal(extractFinalStatus("All good.\n**Final Status: NOT_SELLABLE**"), "NOT_SELLABLE");
  assert.equal(extractFinalStatus("Final Status: ESCALATED"), "ESCALATED");
});

test("extractFinalStatus no longer treats any 'L2' as escalation", () => {
  // Old regex matched the "L2" inside prod_l2 and returned ESCALATED.
  assert.equal(extractFinalStatus("Product prod_l2 is now SELLABLE. Contact the prod_l2 owner."), "SELLABLE");
  assert.equal(extractFinalStatus("No status here"), "UNKNOWN");
  assert.equal(extractFinalStatus("was NOT_SELLABLE, now SELLABLE"), "SELLABLE");
});

test("extractErrorCodes finds known codes, deduplicated", () => {
  assert.deepEqual(
    extractErrorCodes("DLQ had ConsumerDatabaseTimeoutException; later CONSUMERDATABASETIMEOUTEXCEPTION and PERSISTENT_DB_LOCK"),
    ["CONSUMERDATABASETIMEOUTEXCEPTION", "PERSISTENT_DB_LOCK"]
  );
});
