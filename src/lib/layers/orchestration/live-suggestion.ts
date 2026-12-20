import { buildAnalysisContext } from "../context/context-builder";
import type { ReasoningProvider } from "../contracts";
import { interactionMemory } from "../memory/interaction-memory";

export type LiveAudioSignals = {
  intensityPct?: number;
  speaking?: boolean;
  interruption?: boolean;
};

export async function createLiveSuggestion(signals: LiveAudioSignals, provider: ReasoningProvider | null): Promise<string> {
  const context = buildAnalysisContext({});
  if (context.privacy === "off") throw new Error("privacy_off");
  if (context.privacy !== "cloud") {
    return "The Leak: There is not enough information to interpret the interaction.\nThe Fix: Pause, listen, and ask a neutral clarifying question.\nThe Vibe: Calm and attentive.";
  }
  if (!provider) throw new Error("reasoning_provider_unavailable");

  const memory = await interactionMemory.buildSnippet(context.user.preferences, 18, 1600);
  const prompt = `Role: OmniSense, a respectful social communication assistant.
Give concise, practical communication guidance based only on the supplied audio dynamics. Do not claim to know another person's intent or emotions. Do not infer identity or sensitive traits. Prefer clarification and de-escalation over confrontation.

Return exactly three short lines:
The Leak: A cautious description of what the signals may indicate.
The Fix: A respectful action and a sentence the user could say.
The Vibe: Two or three words describing a calm communication approach.

Audio dynamics:
- Intensity (0-100): ${Number(signals.intensityPct) || 0}
- Speaking: ${Boolean(signals.speaking)}
- Interruption: ${signals.interruption ? "yes" : "no"}

Relevant interaction memory:
${memory || "(none)"}

If interruption=yes, prioritize de-escalation and making room for others. If speaking=true and intensity is high, encourage brevity and invite others to contribute.`;
  const suggestion = (await provider.generateText(prompt)).trim().slice(0, 500);
  await interactionMemory.append("suggest", signals, { suggestion: suggestion.slice(0, 240) }, context.user.preferences);
  return suggestion;
}
