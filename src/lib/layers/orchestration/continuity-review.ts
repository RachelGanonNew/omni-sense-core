import type { ReasoningProvider } from "../contracts";
import { buildAnalysisContext } from "../context/context-builder";

type TaskSummary = { title: string };
type FeedbackSummary = { total: number; accuracy: number };

export type ContinuityReviewInput = {
  interactionCount: number;
  pendingTasks: TaskSummary[];
  completedTasks: TaskSummary[];
  feedback: FeedbackSummary;
  longMemory: string;
};

export async function createContinuityReview(
  input: ContinuityReviewInput,
  provider: ReasoningProvider | null,
) {
  const { interactionCount, pendingTasks, completedTasks, feedback, longMemory } = input;
  const context = buildAnalysisContext({});
  if (context.privacy === "off") throw new Error("privacy_off");

  if (context.privacy !== "cloud" || !provider) {
    return {
      mode: "review" as const,
      offline: true,
      summary: `${interactionCount} interactions tracked. ${pendingTasks.length} pending tasks, ${completedTasks.length} completed.`,
      pendingTasks: pendingTasks.slice(-10),
      completedTasks: completedTasks.slice(-10),
      feedback,
      patterns: [],
      reminders: pendingTasks.slice(0, 3).map((task) => `Pending: ${task.title}`),
    };
  }

  const prompt = `You are an autonomous meeting continuity agent. Analyze the user's interaction history and task list to produce a review.

Long-term Memory (recent interactions):
${longMemory || "(none)"}

Tasks:
- Pending: ${pendingTasks.slice(-10).map((task) => task.title).join(", ") || "none"}
- Completed: ${completedTasks.slice(-10).map((task) => task.title).join(", ") || "none"}

Feedback stats: ${feedback.total} ratings, ${(feedback.accuracy * 100).toFixed(0)}% positive

Return ONLY JSON with these keys:
- summary: string (2-3 sentence overview of recent activity)
- patterns: string[] (recurring themes or issues detected across sessions)
- reminders: string[] (proactive follow-ups the user should address)
- goalProgress: string (assessment of long-term goal tracking)
- recommendations: string[] (suggestions for improvement)`;

  let response = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await provider.generateText(prompt);
      break;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }

  const start = response.indexOf("{");
  const end = response.lastIndexOf("}");
  let parsed: Record<string, unknown> = {};
  if (start >= 0 && end > start) {
    try {
      const value = JSON.parse(response.slice(start, end + 1));
      if (value && typeof value === "object" && !Array.isArray(value)) parsed = value;
    } catch {
      parsed = {};
    }
  }

  return {
    mode: "review" as const,
    offline: false,
    ...parsed,
    pendingTasks: pendingTasks.slice(-10),
    completedTasks: completedTasks.slice(-10),
    feedback,
  };
}
