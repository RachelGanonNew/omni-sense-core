import test from "node:test";
import assert from "node:assert/strict";
import { parseGeminiInsightResponse } from "../src/lib/layers/reasoning/gemini-provider.ts";

test("parses a valid JSON insight", () => {
  const insight = parseGeminiInsightResponse(JSON.stringify({
    insight_type: "Communication",
    observation: "The speaker paused before responding.",
    analysis: "The pause is observable; its cause is unknown.",
    action_recommendation: "Ask a clear, respectful follow-up question.",
  }));

  assert.equal(insight.insight_type, "Communication");
  assert.equal(insight.observation, "The speaker paused before responding.");
});

test("accepts a JSON code fence and surrounding explanatory text", () => {
  const insight = parseGeminiInsightResponse(
    'Result:\n```json\n{"observation":"Observed pause","analysis":"Cause unknown","action_recommendation":"Ask politely"}\n```',
  );
  assert.equal(insight.insight_type, "Social");
  assert.equal(insight.observation, "Observed pause");
});

test("rejects invalid JSON, non-object values and missing required fields", () => {
  assert.throws(() => parseGeminiInsightResponse("not json"), /invalid_json/);
  assert.throws(() => parseGeminiInsightResponse("[]"), /invalid_shape/);
  assert.throws(() => parseGeminiInsightResponse('{"observation":"Only one field"}'), /missing_required_fields/);
});

test("ignores non-string fields and bounds untrusted model output", () => {
  const insight = parseGeminiInsightResponse(JSON.stringify({
    insight_type: 42,
    observation: "x".repeat(3_000),
    analysis: "A cautious interpretation.",
    action_recommendation: "Ask a neutral question.",
  }));
  assert.equal(insight.insight_type, "Social");
  assert.equal(insight.observation.length, 2_000);
});
