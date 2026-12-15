import { test } from "node:test";
import assert from "node:assert/strict";
import { extractProductId, getRelevantMemories, UNKNOWN_PRODUCT } from "../src/memory";

test("extractProductId handles the ID formats used by the hub", () => {
  assert.equal(extractProductId("Why is prod000 not showing?"), "prod000");
  assert.equal(extractProductId("The name for prod_9982 is wrong"), "prod_9982");
  assert.equal(extractProductId("Can you check on SKU 1029 again"), "1029");
  assert.equal(extractProductId("Why is GFT-404 listed as $0.00?"), "gft-404");
  assert.equal(extractProductId("The product is broken"), UNKNOWN_PRODUCT);
});

test("getRelevantMemories returns nothing when no product was identified", async () => {
  assert.equal(await getRelevantMemories(UNKNOWN_PRODUCT), "");
});

test("mock memory for SKU 1029 is a factual record, not an instruction", async () => {
  const memory = await getRelevantMemories("1029");
  assert.match(memory, /Product: 1029/);
  assert.doesNotMatch(memory, /MANDATORY|you MUST/i);
});
