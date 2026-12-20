import { getOmniContext } from "../../omnisenseStore";
import { agentGet } from "../../agentStore";
import type { ObservationInput, PrivacyMode, UserContext } from "../contracts";

export type AnalysisContext = {
  user: UserContext;
  privacy: PrivacyMode;
  tuning: string;
};

export function buildAnalysisContext(observation: ObservationInput, overrideSystemInstruction?: string): AnalysisContext {
  const stored = getOmniContext();
  const preferences = (stored.preferences || {}) as Record<string, unknown>;
  const rawMode = preferences.privacyMode;
  const privacy: PrivacyMode = rawMode === "off" || rawMode === "local" ? rawMode : "cloud";
  const session = agentGet();
  const falsePositives = Number(session?.stats?.falsePositives || 0);
  const improvements = Number(session?.stats?.improvements || 0);

  let tuning = "";
  if (falsePositives - improvements >= 3) {
    tuning = "Be conservative. Prefer observable facts and state uncertainty; do not infer intent without evidence.";
  } else if (improvements - falsePositives >= 3) {
    tuning = "Offer a practical next step when the available evidence supports it.";
  }

  return {
    user: {
      systemInstruction: overrideSystemInstruction || stored.systemInstruction,
      preferences,
      historySnippet: stored.historySnippet || "",
    },
    privacy,
    tuning,
  };
}
