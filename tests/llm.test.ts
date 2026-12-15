import { test } from "node:test";
import assert from "node:assert/strict";
import { isAnthropicApiModel, providerName } from "../src/llm";

test("claude-… IDs route to the Anthropic API", () => {
  assert.equal(isAnthropicApiModel("claude-sonnet-5-5"), true);
  assert.equal(providerName("claude-haiku-5-5"), "anthropic");
});

test("Bedrock IDs (including Claude on Bedrock) route to Bedrock", () => {
  for (const id of ["us.anthropic.claude-sonnet-5-5", "anthropic.claude-haiku-5-5", "us.amazon.nova-pro-v1:0", "us.meta.llama3-3-70b-instruct-v1:0"]) {
    assert.equal(isAnthropicApiModel(id), false, id);
    assert.equal(providerName(id), "bedrock", id);
  }
});
