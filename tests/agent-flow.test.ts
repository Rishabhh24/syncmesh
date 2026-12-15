/**
 * End-to-end flow tests: real agent.run(), real hooks, mock MCP services, and a
 * scripted model instead of Bedrock — so they run offline with no AWS credentials.
 *
 * MockMessageModel is an internal Strands test fixture (not exported by the
 * package), imported by path. If a Strands upgrade moves it, update the path.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore — internal fixture, no package export
import { MockMessageModel } from "../node_modules/@strands-agents/sdk/dist/src/__fixtures__/mock-message-model.js";
import { agent } from "../src/agent";

before(() => {
  process.env.BENCHMARK_BYPASS_HAIKU = "true"; // skip the Bedrock classifier call
});

/** Records every conversation the model is shown, so tests can inspect tool results. */
class RecordingModel extends MockMessageModel {
  seen: string[] = [];
  stream(messages: any[], options?: any) {
    this.seen.push(JSON.stringify(messages));
    return super.stream(messages, options);
  }
}

const toolUse = (toolUseId: string, name: string, input: Record<string, unknown>) =>
  ({ type: "toolUseBlock", toolUseId, name, input });
const text = (t: string) => ({ type: "textBlock", text: t });

test("gift item: zero price is annotated and a price sync is hard-blocked", async () => {
  const model = new RecordingModel()
    .addTurn(toolUse("t1", "checkPricing", { productId: "GFT-404" }))
    .addTurn(toolUse("t2", "triggerAutoSync", { productId: "GFT-404", syncType: "price" }))
    .addTurn(text("GFT-404 is a gift item; $0.00 is correct.\nFinal Status: SELLABLE"));

  const result = await agent.run({ userPrompt: "Why is GFT-404 listed as $0.00?", model });
  const lastView = model.seen[model.seen.length - 1];

  assert.match(lastView, /BUSINESS_HINT: This is a 'Gift Item'/, "checkPricing result should carry the gift hint");
  assert.match(lastView, /GIFT_ITEM_POLICY/, "the price sync should be cancelled by the hook");
  assert.doesNotMatch(lastView, /SYNC_TRIGGERED/, "the sync service must not have run");
  assert.equal(result.finalStatus, "SELLABLE");
});

test("transient 503 is retried silently once and disclosed to the model", async () => {
  const model = new RecordingModel()
    .addTurn(toolUse("t1", "triggerAutoSync", { productId: "prod777", syncType: "inventory" }))
    .addTurn(text("Inventory synced after an automatic retry.\nFinal Status: SELLABLE"));

  const result = await agent.run({ userPrompt: "Please fix inventory for prod777.", model });
  const lastView = model.seen[model.seen.length - 1];

  assert.match(lastView, /SYNC_TRIGGERED/, "second attempt should succeed");
  assert.match(lastView, /retried 1 time\(s\).*HTTP_503.*succeeded/, "retry should be disclosed");
  assert.doesNotMatch(lastView, /"status":"error"/, "the failed attempt should be hidden from the model");
  assert.deepEqual(result.steps.map(s => s.tool), ["triggerAutoSync"], "a retry is not a second step");
});

test("memory tools are not exposed to the agent", async () => {
  const model = new RecordingModel()
    .addTurn(toolUse("t1", "deleteMemory", { memoryContentId: "mem-1" }))
    .addTurn(text("Final Status: SELLABLE"));

  await agent.run({ userPrompt: "Delete memory for prod000", model });
  assert.match(model.seen[model.seen.length - 1], /not found in registry/);
});
