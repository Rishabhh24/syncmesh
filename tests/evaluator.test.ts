import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJudgeResponse } from "../src/evaluator";

test("parses a clean JSON judge reply", () => {
  assert.deepEqual(parseJudgeResponse('{"score": 92, "reasoning": "Matches."}'), { score: 92, reasoning: "Matches." });
});

test("reads the score when the reasoning has unescaped quotes", () => {
  const raw = '{"score": 78, "reasoning": "It reported the retry instead of a "silent" recovery."}';
  const r = parseJudgeResponse(raw);
  assert.equal(r.score, 78);
  assert.equal(r.failed, undefined);
});

test("handles code fences and clamps out-of-range scores", () => {
  assert.equal(parseJudgeResponse('```json\n{"score": 140, "reasoning": "x"}\n```').score, 100);
});

test("a reply with no score is a judge failure", () => {
  const r = parseJudgeResponse("I cannot grade this.");
  assert.equal(r.score, 0);
  assert.equal(r.failed, true);
});
