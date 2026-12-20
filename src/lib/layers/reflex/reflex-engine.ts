import type { GateDecision } from "../decision/decision-gate";
import type { WorldState } from "../world-state/world-state";

/** Tiny deterministic suggestions only; this layer never infers intent or emotion. */
export function runReflex(state: WorldState, decision: GateDecision): string | null {
  if (decision.mode !== "reflex") return null;
  if (decision.reason === "interruption_signal") {
    return "Pause briefly; give the other person room to finish.";
  }
  if (decision.reason === "high_intensity") {
    return "Lower your pace; keep the next point brief.";
  }
  return null;
}
