import { GoogleGenerativeAI } from "@google/generative-ai";
import type { Insight, ReasoningProvider, ReasoningRequest } from "../contracts";

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("reasoning_provider_invalid_json");
  return JSON.parse(text.slice(start, end + 1));
}

function normalizeInsight(value: any): Insight {
  return {
    insight_type: String(value?.insight_type || "Social"),
    observation: String(value?.observation || ""),
    analysis: String(value?.analysis || ""),
    action_recommendation: String(value?.action_recommendation || ""),
  };
}

export class GeminiReasoningProvider implements ReasoningProvider {
  private model: any;
  constructor(apiKey: string, modelName = process.env.GEMINI_MODEL || "gemini-3-pro-preview") {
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
        return normalizeInsight(extractJson(response.response.text().trim()));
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
