import test from "node:test";
import assert from "node:assert/strict";
import { AudioTurnDetector } from "../src/lib/layers/perception/audio-turn-detector.ts";

test("starts speaking only after crossing the start threshold", () => {
  const detector = new AudioTurnDetector(0.06, 0.03, 300, 100);
  assert.deepEqual(detector.update(0.05, 1_000), {
    speaking: false,
    speechStarted: false,
    turnEnded: false,
  });
  assert.deepEqual(detector.update(0.08, 1_100), {
    speaking: true,
    speechStarted: true,
    turnEnded: false,
  });
});

test("keeps a turn open during the hangover and ends it after silence", () => {
  const detector = new AudioTurnDetector(0.06, 0.03, 300, 100);
  detector.update(0.08, 1_000);
  assert.equal(detector.update(0, 1_200).speaking, true);
  assert.equal(detector.update(0, 1_299).turnEnded, false);
  assert.deepEqual(detector.update(0, 1_300), {
    speaking: false,
    speechStarted: false,
    turnEnded: true,
  });
});

test("sub-threshold energy does not extend a speaking turn", () => {
  const detector = new AudioTurnDetector(0.06, 0.03, 300, 100);
  detector.update(0.08, 1_000);
  detector.update(0.02, 1_100);
  assert.equal(detector.update(0.02, 1_300).turnEnded, true);
});

test("reset clears the active turn", () => {
  const detector = new AudioTurnDetector();
  detector.update(0.1, 1_000);
  detector.reset();
  assert.deepEqual(detector.update(0, 5_000), {
    speaking: false,
    speechStarted: false,
    turnEnded: false,
  });
});

test("invalid configuration is clamped to safe finite ranges", () => {
  const detector = new AudioTurnDetector(Number.NaN, -1, 99_000, 99_000);
  assert.deepEqual(detector.update(0.1, 1_000), {
    speaking: true,
    speechStarted: true,
    turnEnded: false,
  });
  assert.equal(detector.update(0, 3_000).turnEnded, true);
});
