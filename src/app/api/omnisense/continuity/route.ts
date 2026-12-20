import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { getOmniContext } from "@/lib/omnisenseStore";
import { listRecentInteractions, buildLongMemorySnippet } from "@/lib/longMemory";
import { listTasks } from "@/lib/taskStore";
import { feedbackStats } from "@/lib/feedbackStore";
import { createContinuityReview } from "@/lib/layers/orchestration/continuity-review";

export async function GET(req: NextRequest) {
  const rate = await rateLimitRequest(req, "continuity-review", 10, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  try {
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode") || "summary";
    const { preferences } = getOmniContext();
    const interactions = await listRecentInteractions({ limit: 100, preferences: preferences || {} });
    const tasks = listTasks();
    const stats = feedbackStats();

    if (mode === "timeline") {
      const byDay: Record<string, { count: number; kinds: Record<string, number>; first: number; last: number }> = {};
      for (const event of interactions) {
        const timestamp = typeof event.t === "number" && event.t > 0 ? event.t : Date.now();
        const date = new Date(timestamp);
        const day = (isNaN(date.getTime()) ? new Date() : date).toISOString().slice(0, 10);
        if (!byDay[day]) byDay[day] = { count: 0, kinds: {}, first: event.t, last: event.t };
        byDay[day].count++;
        byDay[day].kinds[event.kind] = (byDay[day].kinds[event.kind] || 0) + 1;
        if (event.t < byDay[day].first) byDay[day].first = event.t;
        if (event.t > byDay[day].last) byDay[day].last = event.t;
      }
      const timeline = Object.entries(byDay)
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([day, data]) => ({ day, ...data }));

      return NextResponse.json({
        timeline,
        totalInteractions: interactions.length,
        tasks: tasks.slice(-20),
        feedback: stats,
      });
    }

    if (mode === "review") {
      const longMemory = await buildLongMemorySnippet({ preferences: preferences || {}, limit: 60, maxChars: 4000 });
      const pendingTasks = tasks.filter((task) => task.status === "pending" || task.status === "in_progress");
      const completedTasks = tasks.filter((task) => task.status === "done");
      const review = await createContinuityReview(
        {
          interactionCount: interactions.length,
          pendingTasks,
          completedTasks,
          feedback: stats,
          longMemory,
        },
        getReasoningProvider(),
      );
      return NextResponse.json(review);
    }

    return NextResponse.json({
      mode: "summary",
      totalInteractions: interactions.length,
      recentKinds: interactions.slice(0, 20).map((interaction) => interaction.kind),
      tasks: {
        total: tasks.length,
        pending: tasks.filter((task) => task.status === "pending").length,
        inProgress: tasks.filter((task) => task.status === "in_progress").length,
        done: tasks.filter((task) => task.status === "done").length,
        blocked: tasks.filter((task) => task.status === "blocked").length,
      },
      feedback: stats,
      oldestInteraction: interactions.length
        ? new Date(typeof interactions[interactions.length - 1].t === "number" ? interactions[interactions.length - 1].t : Date.now()).toISOString()
        : null,
      newestInteraction: interactions.length
        ? new Date(typeof interactions[0].t === "number" ? interactions[0].t : Date.now()).toISOString()
        : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const status = message === "privacy_off" ? 403 : 500;
    return NextResponse.json({ error: status === 403 ? message : "failed" }, { status });
  }
}
