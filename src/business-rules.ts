/**
 * business-rules.ts — dependency-free business rules shared by the orchestrator
 * and the MCP service Lambdas (kept separate so Lambdas don't bundle the agent SDK).
 */

const GIFT_SKU_PATTERN = /^(GFT|SAMPLE)-/i;

/** Promotional SKUs whose $0.00 price is the correct business state. */
export function isGiftSku(productId: unknown): boolean {
  return typeof productId === "string" && GIFT_SKU_PATTERN.test(productId.trim());
}

/** True when a pricing payload reports a zero price (any of the known field names). */
export function hasZeroPrice(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  return [p.authoritativePrice, p.price, p.webPrice].some(v => v !== undefined && v !== null && Number(v) === 0);
}
