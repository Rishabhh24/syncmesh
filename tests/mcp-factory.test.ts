import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { config } from "../src/config";
import { createToolHandler } from "../src/mcp-server-factory";
import { isTransientError } from "../src/agent-policies";

const original = { USE_MOCKS: config.USE_MOCKS, INTERNAL_KEY: config.INTERNAL_KEY };
afterEach(() => Object.assign(config, original));

const lambdaContext = { getRemainingTimeInMillis: () => 5000 };
const callEvent = (headers: Record<string, string>) => ({
  headers,
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "probeTool", arguments: {} } }),
}) as any;

const meta = { name: "probeTool", description: "test", inputSchema: z.object({}) };

test("tool Lambdas reject calls without the shared key", async () => {
  Object.assign(config, { USE_MOCKS: false, INTERNAL_KEY: "s3cret" });
  const handler = createToolHandler(meta, async () => ({ content: [{ type: "text", text: "ok" }] }));

  const denied: any = await handler(callEvent({}), lambdaContext);
  assert.equal(denied.statusCode, 403);

  const allowed: any = await handler(callEvent({ "x-api-key": "s3cret" }), lambdaContext);
  assert.equal(allowed.statusCode, 200);
  assert.equal(JSON.parse(allowed.body).result.content[0].text, "ok");
});

test("thrown AWS errors keep their name so the orchestrator can retry them", async () => {
  Object.assign(config, { USE_MOCKS: true, INTERNAL_KEY: undefined });
  const handler = createToolHandler(meta, async () => {
    const err = new Error("Rate of requests exceeds the allowed throughput.");
    err.name = "ThrottlingException";
    throw err;
  });

  const res: any = await handler(callEvent({}), lambdaContext);
  const result = JSON.parse(res.body).result;
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /ThrottlingException/);
  assert.equal(isTransientError(result.content[0].text), true);
});
