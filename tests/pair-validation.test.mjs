import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidPairSessionId,
  parsePairDescription,
} from "../src/lib/pairValidation.ts";

test("validates generated and legacy pairing session IDs", () => {
  assert.equal(isValidPairSessionId("s_abcdefgh"), true);
  assert.equal(isValidPairSessionId("s_A1_b2-C3_d4"), true);
  assert.equal(isValidPairSessionId("short"), false);
  assert.equal(isValidPairSessionId("s_bad/value"), false);
  assert.equal(isValidPairSessionId("s_" + "x".repeat(65)), false);
});

test("accepts only the expected bounded WebRTC session description", () => {
  assert.deepEqual(parsePairDescription({ type: "offer", sdp: "v=0\r\n" }, "offer"), {
    type: "offer",
    sdp: "v=0\\r\\n",
  });
  assert.equal(parsePairDescription({ type: "answer", sdp: "v=0" }, "offer"), null);
  assert.equal(parsePairDescription({ type: "offer", sdp: " " }, "offer"), null);
  assert.equal(parsePairDescription({ type: "offer", sdp: "x".repeat(24 * 1024 + 1) }, "offer"), null);
  assert.equal(parsePairDescription(["offer", "v=0"], "offer"), null);
});
