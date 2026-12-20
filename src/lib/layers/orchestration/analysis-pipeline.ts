import { agentAddEvent } from "../../agentStore";
import { buildAnalysisContext } from "../context/context-builder";
import type { Insight, ObservationInput, ReasoningProvider } from "../contracts";
import { interactionMemory } from "../memory/interaction-memory";
import { presentInsight } from "../presentation/insight-presenter";

function localInsight(observation: ObservationInput): Insight {
  const hasSignals = Boolean(observation.transcript || observation.audioDynamics || observation.visionHints);
  return {
    insight_type: "Social",
    observation: hasSignals ? "Local mode is using only the signals available on this device." : "No usable interaction signals were supplied.",
    analysis: "Cloud reasoning is disabled. This result is a limited heuristic response, not an interpretation of another person's intent.",
    action_recommendation: "Pause and observe what was actually said.\nAsk a clear, neutral question if something is unclear.\nGive everyone room to respond.",
    confidence: 0.35,
  };
}

export async function runAnalysisPipeline(
  observation: ObservationInput,
  provider: ReasoningProvider | null,
  overrideSystemInstruction?: string,
): Promise<Insight> {
  const context = buildAnalysisContext(observation, overrideSystemInstruction);
  if (context.privacy === "off") throw new Error("privacy_off");

  if (context.privacy === "local" || !provider) {
    const result = presentInsight(localInsight(observation));
    const { images: _transientImages, ...safeObservation } = observation;
    await interactionMemory.append("omni.analyze.local", safeObservation, result, context.user.preferences, { privacy: context.privacy });
    agentAddEvent("insight", result);
    return result;
  }

  const longMemory = await interactionMemory.buildSnippet(context.user.preferences, 24, 2200);
  const raw = await provider.analyze({
    systemInstruction: context.user.systemInstruction,
    context: context.user,
    observation,
    longMemory,
    tuning: context.tuning,
    images: observation.images,
  });
  const confidence = await provider.scoreConfidence(raw);
  const result = presentInsight({ ...raw, confidence });

  const { images: _transientImages, ...safeObservation } = observation;
  await interactionMemory.append("omni.analyze", safeObservation, result, context.user.preferences, { privacy: context.privacy });
  agentAddEvent("insight", result);
  return result;
}
