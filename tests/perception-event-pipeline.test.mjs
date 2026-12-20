import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePerceptionEvents,
  perceptionEventsToSamples,
} from "../src/lib/layers/perception/event-pipeline.ts";

test("normalizes mixed signals into typed, ordered events", () => {
  const events = normalizePerceptionEvents([
    { id: "b", timestamp: 9_900, audio: { intensityPct: 140, speaking: true } },
    { id: "a", timestamp: 9_800, vision: { motionLevel: 0.4, sceneChanged: true } },
    { id: "c", timestamp: 9_900, transcript: "  hello there  " },
  ], 10_000, "session-1");

  assert.deepEqual(events.map((event) => event.type), [
    "visual_signal", "audio_signal", "transcript_final",
  ]);
  assert.equal(events[1].type === "audio_signal" ? events[1].payload.intensityPct : null, 100);
  assert.equal(events[0].sessionId, "session-1");
});

test("drops malformed, stale, future and duplicate events", () => {
  const events = normalizePerceptionEvents([
    null,
    { id: "dup", timestamp: 9_900, audio: { speaking: true } },
    { id: "dup", timestamp: 9_901, audio: { speaking: false } },
    { id: "stale", timestamp: -100_000, audio: { speaking: true } },
    { id: "future", timestamp: 12_001, audio: { speaking: true } },
    { id: "bad", timestamp: Number.NaN, transcript: "ignored" },
  ], 10_000);

  assert.equal(events.length, 1);
  assert.equal(events[0].id, "dup:audio");
});

test("bounds transcript content and ignores empty transcript", () => {
  const events = normalizePerceptionEvents([
    { timestamp: 9_999, transcript: " ".repeat(10) },
    { timestamp: 9_999, transcript: "x".repeat(800) },
  ], 10_000);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "transcript_final");
  assert.equal(events[0].type === "transcript_final" ? events[0].payload.text.length : 0, 500);
});

test("folds typed events into bounded world-state samples", () => {
  const events = normalizePerceptionEvents([
    { timestamp: 9_900, audio: { speaking: true, intensityPct: 40 } },
    { timestamp: 9_900, vision: { motionLevel: 0.2 } },
    { timestamp: 9_900, transcript: "hello" },
  ], 10_000);
  const samples = perceptionEventsToSamples(events);
  assert.equal(samples.length, 1);
  assert.deepEqual(samples[0], {
    timestamp: 9_900,
    audio: { speaking: true, intensityPct: 40 },
    vision: { motionLevel: 0.2 },
    transcript: "hello",
  });
});

test("replaces blank IDs and rejects out-of-window visual sample timestamps", () => {
  const events = normalizePerceptionEvents([
    { id: "   ", timestamp: 9_900, vision: { motionLevel: 0.3, sampledAt: -100_000 } },
  ], 10_000);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "visual_signal");
  assert.notEqual(events[0].id, ":visual");
  assert.equal(events[0].type === "visual_signal" ? events[0].payload.sampledAt : undefined, undefined);
});
