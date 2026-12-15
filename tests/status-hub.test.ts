import { test } from "node:test";
import assert from "node:assert/strict";
import { probeService } from "../src/mcp-server/status-hub";

const healthy = () => new Response(JSON.stringify({ result: { metadata: { lambda: "svc", version: "1.0.0" } } }), { status: 200 });
const throttled = () => new Response(JSON.stringify({ Message: "Rate Exceeded." }), { status: 429 });

/** A fetch that plays back the given responses in order and counts calls. */
function scripted(...responses: Array<() => Response>) {
  let calls = 0;
  const fn = (async () => responses[Math.min(calls++, responses.length - 1)]()) as unknown as typeof fetch;
  return { fn, calls: () => calls };
}

test("a throttled probe is retried and reports HEALTHY", async () => {
  const f = scripted(throttled, throttled, healthy);
  const r = await probeService("svc", "https://example", "c1", f.fn);
  assert.equal(r.status, "HEALTHY");
  assert.equal(r.throttledRetries, 2);
  assert.equal(f.calls(), 3);
});

test("a probe that stays throttled is reported as THROTTLED, not healthy", async () => {
  const f = scripted(throttled);
  const r = await probeService("svc", "https://example", "c2", f.fn);
  assert.equal(r.status, "THROTTLED");
  assert.equal(f.calls(), 4); // 1 attempt + 3 retries
});

test("a real failure is not retried", async () => {
  const f = scripted(() => new Response("boom", { status: 500 }));
  const r = await probeService("svc", "https://example", "c3", f.fn);
  assert.equal(r.status, "UNHEALTHY");
  assert.equal(f.calls(), 1);
});
