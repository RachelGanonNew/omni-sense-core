import { GoogleGenerativeAI } from "@google/generative-ai";
import type { Insight, ReasoningProvider, ReasoningRequest } from "../contracts";

const MAX_INSIGHT_FIELD_CHARS = 2_000;

function boundedText(value: unknown, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, MAX_INSIGHT_FIELD_CHARS);
}

export function parseGeminiInsightResponse(text: string): Insight {
  const trimmed = text.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("reasoning_provider_invalid_json");
    try {
      parsed = JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      throw new Error("reasoning_provider_invalid_json");
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("reasoning_provider_invalid_shape");
  }

  const value = parsed as Record<string, unknown>;
  const insight: Insight = {
    insight_type: boundedText(value.insight_type, "Social") || "Social",
    observation: boundedText(value.observation),
    analysis: boundedText(value.analysis),
    action_recommendation: boundedText(value.action_recommendation),
  };

  if (!insight.observation || !insight.analysis || !insight.action_recommendation) {
    throw new Error("reasoning_provider_missing_required_fields");
  }
  return insight;
}

export class GeminiReasoningProvider implements ReasoningProvider {
  private model: any;
  constructor(apiKey: string, modelName = process.env.GEMINI_MODEL || "gemini-3.8-flash") {
    const client = new GoogleGenerativeAI(apiKey);
    this.model = client.getGenerativeModel({ model: modelName });
  }

  async analyze(request: ReasoningRequest): Promise<Insight> {
    const prompt = `${request.systemInstruction}

USER CONTEXT:
${JSON.stringify(request.context.preferences)}
${request.context.historySnippet}

OBSERVATIONS:
Audio features: ${JSON.stringify(request.observation.audioDynamics || {})}
Visual context: ${JSON.stringify(request.observation.visionHints || {})}
Transcript: ${String(request.observation.transcript || "").slice(0, 1000)}

RELEVANT MEMORY:
${request.longMemory || "(none)"}

${request.tuning}

Return ONLY a JSON object with keys insight_type, observation, analysis, action_recommendation.
Ground every statement in the supplied observations. Do not claim certainty about another person's thoughts or emotions. Do not infer identity or sensitive traits. If evidence is insufficient, say so.
The action_recommendation must contain practical, respectful communication and safe de-escalation guidance.`;

    const parts: any[] = [{ text: prompt }];
    for (const image of (request.images || []).slice(0, 12)) {
      if (image.data) parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    }

    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await this.model.generateContent({ contents: [{ role: "user", parts }] });
        return parseGeminiInsightResponse(response.response.text());
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    throw lastError instanceof Error ? lastError : new Error("reasoning_provider_failed");
  }

  async generateText(prompt: string): Promise<string> {
    const response = await this.model.generateContent({ contents: [{ role: "user", parts: [{ text: prompt }] }] });
    return response.response.text().trim();
  }

  async scoreConfidence(insight: Insight): Promise<number> {
    const prompt = `Rate how well this insight is grounded in evidence, clear, and safe from 0 to 1. Return only a decimal number.
Observation: ${insight.observation}
Analysis: ${insight.analysis}
Recommendation: ${insight.action_recommendation}`;
    try {
      const response = await this.model.generateContent({ contents: [{ role: "user", parts: [{ text: prompt }] }] });
      const value = Number.parseFloat(response.response.text().trim());
      return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
    } catch {
      return 0.5;
    }
  }
}
