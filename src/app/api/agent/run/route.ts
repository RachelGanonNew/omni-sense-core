import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { assembleLongContext } from "@/lib/context";
import { runAgentStep } from "@/lib/agent";
import { agentAddEvent } from "@/lib/agentStore";
import { getOmniContext } from "@/lib/omnisenseStore";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "agent-run", 5, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const goal = typeof value.goal === "string" ? value.goal.trim().slice(0, 2000) : "";
    if (!goal) return NextResponse.json({ error: "missing_goal" }, { status: 400 });

    const storedPrivacy = getOmniContext().preferences?.privacyMode;
    const requestedPrefs = value.preferences && typeof value.preferences === "object" && !Array.isArray(value.preferences)
      ? value.preferences as Record<string, unknown> : {};
    if (storedPrivacy === "off" || requestedPrefs.privacyMode === "off") {
      return NextResponse.json({ error: "privacy_off" }, { status: 403 });
    }

    const rawSteps = Number(value.steps ?? 3);
    const steps = Number.isFinite(rawSteps) ? Math.max(1, Math.min(10, Math.floor(rawSteps))) : 3;
    const rawMaxTools = Number(value.maxToolsPerStep ?? 2);
    const maxTools = Number.isFinite(rawMaxTools) ? Math.max(0, Math.min(5, Math.floor(rawMaxTools))) : 2;
    const started = Date.now();
    const trace: Array<{ i: number; out: Awaited<ReturnType<typeof runAgentStep>> }> = [];
    let final: string | null = null;

    for (let i = 0; i < steps; i++) {
      const longCtx = assembleLongContext();
      const observation = { goal, step_index: i, long_context_hint: longCtx.slice(0, 2000) };
      const out = await runAgentStep({ observation, preferences: requestedPrefs, maxTools });
      trace.push({ i, out });
      agentAddEvent("system", { kind: "agent.run_step", index: i, tools: out.toolCalls.length });
      if (out.final) {
        final = String(out.final);
        break;
      }
    }

    return NextResponse.json({ ok: true, goal, steps: trace.length, final, ms: Date.now() - started });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "failed";
    agentAddEvent("system", { kind: "agent.run_failed", error: detail });
    return NextResponse.json({ error: "failed", detail }, { status: 500 });
  }
}
