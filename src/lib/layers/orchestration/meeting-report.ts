import { buildAnalysisContext } from "../context/context-builder";
import type { ReasoningProvider } from "../contracts";

export type ReportSession = {
  id: string;
  startedAt?: number;
  endedAt?: number;
  stats?: Record<string, unknown>;
  events?: Array<{ type: string; data: unknown }>;
};

export async function createMeetingReport(sess: ReportSession, provider: ReasoningProvider | null) {
  const context = buildAnalysisContext({});
  const outline = {
    sessionId: sess.id,
    startedAt: sess.startedAt,
    endedAt: sess.endedAt,
    stats: sess.stats || {},
    insights: (sess.events || []).filter((event) => event.type === "insight").map((event) => event.data).slice(-50),
  };

  if (!provider || context.privacy !== "cloud") {
    const actions = outline.insights.slice(-5).map((item: any, index: number) => ({
      title: (item?.action_recommendation || "Follow up") + " (#" + (index + 1) + ")",
    }));
    return {
      mode: "local",
      summary: "Session concluded. Key insights captured. See actions below.",
      risks: [],
      actions,
      outline,
    };
  }

  const prompt = `${context.user.systemInstruction}

Create a concise post-meeting report from recent insights. Return ONLY JSON with keys: summary, risks (array of strings), actions (array of {title, owner?, due?}).
Do not include sensitive attributes. Keep total under 180 words.

Recent insights: ${JSON.stringify(outline.insights).slice(0, 8000)}`;
  const response = await provider.generateText(prompt);
  const start = response.indexOf("{");
  const end = response.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("meeting_report_invalid_json");
  const parsed = JSON.parse(response.slice(start, end + 1));
  return { mode: "cloud", ...parsed, outline };
}
