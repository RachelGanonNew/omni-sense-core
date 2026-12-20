import type { Insight } from "../contracts";

export function presentInsight(insight: Insight): Insight {
  return {
    insight_type: insight.insight_type || "Social",
    observation: insight.observation.trim(),
    analysis: insight.analysis.trim(),
    action_recommendation: insight.action_recommendation.trim(),
    ...(typeof insight.confidence === "number" ? { confidence: Math.max(0, Math.min(1, insight.confidence)) } : {}),
  };
}
