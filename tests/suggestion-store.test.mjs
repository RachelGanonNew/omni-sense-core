import test from "node:test";
import assert from "node:assert/strict";
import { transitionSuggestionRecord } from "../src/lib/suggestionLifecycle.ts";

const pending = {
  id: "2fd0a7f5-842b-4e0d-8f87-25b96d72a1c4",
  createdAt: 1_000,
  expiresAt: 86_401_000,
  status: "pending",
};

test("records a first rating and stamps its time", () => {
  const result = transitionSuggestionRecord(pending, "up", 2_000);
  assert.equal(result.result, "recorded");
  assert.equal(result.record?.status, "rated");
  assert.equal(result.record?.rating, "up");
  assert.equal(result.record?.ratedAt, 2_000);
});

test("rejects duplicate ratings", () => {
  const result = transitionSuggestionRecord(
    { ...pending, status: "rated", rating: "down", ratedAt: 2_000 },
    "up",
    3_000,
  );
  assert.equal(result.result, "already_rated");
});

test("rejects ratings after the suggestion expires", () => {
  const result = transitionSuggestionRecord(pending, "down", pending.expiresAt);
  assert.equal(result.result, "expired");
});

test("does not mutate the pending record", () => {
  const result = transitionSuggestionRecord(pending, "down", 2_000);
  assert.equal(pending.status, "pending");
  assert.equal(result.record?.status, "rated");
});

test("records accepted, dismissed and ignored outcomes once", async () => {
  const { transitionSuggestionOutcome } = await import("../src/lib/suggestionLifecycle.ts");
  for (const outcome of ["accepted", "dismissed", "ignored"]) {
    const result = transitionSuggestionOutcome(pending, outcome, 2_000);
    assert.equal(result.result, "recorded");
    assert.equal(result.record?.status, outcome);
    assert.equal(result.record?.finalizedAt, 2_000);
    assert.equal(
      transitionSuggestionOutcome(result.record, "ignored", 3_000).result,
      "already_rated",
    );
  }
});
