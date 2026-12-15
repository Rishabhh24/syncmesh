import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { config } from "../src/config";
import { checkApiKey, getHeader } from "../src/auth";

const original = { USE_MOCKS: config.USE_MOCKS, INTERNAL_KEY: config.INTERNAL_KEY };
const set = (values: Partial<typeof original>) => Object.assign(config, values);
afterEach(() => set(original));

test("getHeader is case-insensitive", () => {
  assert.equal(getHeader({ "X-Api-Key": "abc" }, "x-api-key"), "abc");
  assert.equal(getHeader(undefined, "x-api-key"), undefined);
});

test("valid key is accepted, wrong or missing key is rejected with 403", () => {
  set({ USE_MOCKS: false, INTERNAL_KEY: "s3cret" });
  assert.deepEqual(checkApiKey({ "x-api-key": "s3cret" }), { ok: true });
  const wrong = checkApiKey({ "x-api-key": "nope" });
  assert.equal(wrong.ok, false);
  assert.equal(!wrong.ok && wrong.statusCode, 403);
  const missing = checkApiKey({});
  assert.equal(!missing.ok && missing.statusCode, 403);
});

test("fails closed with 500 when no key is configured outside mock mode", () => {
  set({ USE_MOCKS: false, INTERNAL_KEY: undefined });
  const result = checkApiKey({ "x-api-key": "anything" });
  assert.equal(!result.ok && result.statusCode, 500);
});

test("mock mode without a configured key allows local calls", () => {
  set({ USE_MOCKS: true, INTERNAL_KEY: undefined });
  assert.deepEqual(checkApiKey({}), { ok: true });
});
