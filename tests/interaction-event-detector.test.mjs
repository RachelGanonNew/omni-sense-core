import test from "node:test";
import assert from "node:assert/strict";
import { detectInteractionEvents } from "../src/lib/layers/perception/interaction-event-detector.ts";

test("derives observable speech, intensity, interruption, visual and transcript events", () => {
  const events = detectInteractionEvents([
    { timestamp: 100, audio: { speaking: false, intensityPct: 10 } },
    { timestamp: 200, audio: { speaking: true, intensityPct: 85 } },
    {
      timestamp: 300,
      audio: { speaking: true, intensityPct: 90, interruption: true },
      vision: { sceneChanged: true },
      transcript: "hello there",
    },
    {
      timestamp: 400,
      audio: { speaking: false, intensityPct: 0, interruption: false },
      vision: { sceneChanged: false },
      transcript: "hello there",
    },
  ]);

  assert.deepEqual(events.map((event) => event.kind), [
    "speech_started",
    "high_intensity",
    "interruption_signal",
    "visual_change",
    "transcript_observed",
    "speech_ended",
  ]);
  assert.equal(events[4].evidence.includes("hello there"), true);
});

test("does not repeatedly emit sustained flags or duplicate transcript text", () => {
  const events = detectInteractionEvents([
    { timestamp: 100, audio: { speaking: true, intensityPct: 90, interruption: true }, transcript: "same" },
    { timestamp: 200, audio: { speaking: true, intensityPct: 95, interruption: true }, transcript: "same" },
    { timestamp: 300, audio: { speaking: true, intensityPct: 91, interruption: true }, transcript: "same" },
  ]);

  assert.deepEqual(events.map((event) => event.kind), [
    "speech_started",
    "high_intensity",
    "interruption_signal",
    "transcript_observed",
  ]);
});

test("bounds the derived timeline and evidence text", () => {
  const samples = Array.from({ length: 20 }, (_, index) => ({
    timestamp: index + 1,
    audio: { speaking: index % 2 === 0, intensityPct: 90, interruption: index % 2 === 0 },
    vision: { sceneChanged: index % 2 === 0 },
    transcript: "x".repeat(500),
  }));
  const events = detectInteractionEvents(samples);
  assert.equal(events.length <= 24, true);
  assert.equal(events.every((event) => event.evidence.length <= 160), true);
});
