import type { PrivacyMode } from "../contracts";
import type { WorldState } from "../world-state/world-state";

export type GateDecision =
  | { mode: "off"; reason: "privacy_off" }
  | { mode: "silent"; reason: "insufficient_evidence" | "no_action_needed" }
  | { mode: "reflex"; reason: "interruption_signal" | "high_intensity" }
  | { mode: "cloud"; reason: "contextual_reasoning_needed" };

/** Deterministic gate: prefer silence unless a narrow, observable signal justifies intervention. */
export function decideNextStep(state: WorldState, privacy: PrivacyMode): GateDecision {
  if (privacy === "off") return { mode: "off", reason: "privacy_off" };

  const hasEvidence = state.evidence.hasAudio || state.evidence.hasVision || state.evidence.hasTranscript;
  if (!hasEvidence) return { mode: "silent", reason: "insufficient_evidence" };

  if (state.audio.interruption) return { mode: "reflex", reason: "interruption_signal" };
  if (state.audio.speaking && (state.audio.intensityPct ?? 0) >= 82) {
    return { mode: "reflex", reason: "high_intensity" };
  }

  if (privacy === "local") return { mode: "silent", reason: "no_action_needed" };
  if (state.evidence.hasTranscript || state.evidence.hasVision) {
    return { mode: "cloud", reason: "contextual_reasoning_needed" };
  }
  return { mode: "silent", reason: "no_action_needed" };
}
