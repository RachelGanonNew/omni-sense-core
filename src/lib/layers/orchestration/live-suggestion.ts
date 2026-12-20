import { buildAnalysisContext } from "../context/context-builder";
import { feedbackStats } from "../../feedbackStore";
import type { ReasoningProvider } from "../contracts";
import { interactionMemory } from "../memory/interaction-memory";
import { decideNextStep } from "../decision/decision-gate";
import { runReflex } from "../reflex/reflex-engine";
import { buildWorldState, type SignalSample } from "../world-state/world-state";

export type LiveAudioSignals = {
  intensityPct?: number;
  speaking?: boolean;
  interruption?: boolean;
};

export async function createLiveSuggestion(
  signals: LiveAudioSignals,
  provider: ReasoningProvider | null,
  recentSamples: SignalSample[] = [],
  suggestionId?: string,
): Promise<string> {
  const context = buildAnalysisContext({});
  if (context.privacy === "off") throw new Error("privacy_off");

  const now = Date.now();
  const boundedSamples = recentSamples.slice(-119).map((sample) => ({
    timestamp: sample.timestamp,
    audio: sample.audio,
    vision: sample.vision,
    transcript: sample.transcript,
  }));
  boundedSamples.push({
    timestamp: now,
    audio: {
      intensityPct: Number.isFinite(signals.intensityPct) ? Math.max(0, Math.min(100, Number(signals.intensityPct))) : 0,
      speaking: signals.speaking === true,
      interruption: signals.interruption === true,
    },
    vision: undefined,
    transcript: undefined,
  });

  const worldState = buildWorldState(boundedSamples, now);
  const decision = decideNextStep(worldState, context.privacy);
  const reflex = runReflex(worldState, decision);
  if (reflex) {
    await interactionMemory.append("suggest.reflex", { audio: worldState.audio }, { suggestion: reflex }, context.user.preferences, { suggestionId });
    return reflex;
  }

  if (decision.mode === "silent") {
    if (context.privacy === "local") {
      const localSuggestion = "Pause, listen, and ask a neutral clarifying question if needed.";
      await interactionMemory.append(
        "suggest.local",
        { audio: worldState.audio, evidence: worldState.evidence },
        { suggestion: localSuggestion },
        context.user.preferences,
        { suggestionId },
      );
      return localSuggestion;
    }
    return "";
  }
  if (decision.mode === "off") throw new Error("privacy_off");
  if (!provider) throw new Error("reasoning_provider_unavailable");

  const memory = await interactionMemory.buildSnippet(context.user.preferences, 18, 1600);
  const feedback = feedbackStats("live_suggestion");
  const feedbackHint = feedback.total >= 5
    ? `Recent live-suggestion feedback: ${feedback.accuracy >= 0.7 ? "mostly helpful" : "mixed or mostly unhelpful"} (${feedback.up} helpful, ${feedback.down} not helpful). Adjust conservatism accordingly.`
    : "There is not yet enough live-suggestion feedback to adapt behavior.";
  const prompt = `Role: OmniSense, a respectful social communication assistant.
Give concise, practical communication guidance based only on the supplied evidence. Do not claim to know another person's intent or emotions. Do not infer identity or sensitive traits. Prefer clarification and de-escalation over confrontation.

Return exactly three short lines:
The Signal: A cautious description of what the evidence may indicate.
The Fix: A respectful action and a sentence the user could say.
The Vibe: Two or three words describing a calm communication approach.

Rolling world state (last 60 seconds):
${JSON.stringify(worldState)}

Relevant interaction memory:
${memory || "(none)"}

Feedback calibration:
${feedbackHint}

If evidence is insufficient, recommend staying silent rather than inventing an interpretation.`;
  const suggestion = (await provider.generateText(prompt)).trim().slice(0, 500);
  if (suggestion) {
    await interactionMemory.append("suggest", worldState, { suggestion: suggestion.slice(0, 240) }, context.user.preferences, { suggestionId });
  }
  return suggestion;
}
