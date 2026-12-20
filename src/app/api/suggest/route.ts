import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { createLiveSuggestion } from "@/lib/layers/orchestration/live-suggestion";
import { normalizePerceptionEvents, perceptionEventsToSamples } from "@/lib/layers/perception/event-pipeline";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { createSuggestionRecord } from "@/lib/suggestionStore";

function parseRecentSamples(value: unknown) {
  const events = normalizePerceptionEvents(value, Date.now());
  return perceptionEventsToSamples(events);
}

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "live-suggest", 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const rawIntensity = Number(value.intensityPct);
    const suggestionId = randomUUID();
    const suggestion = await createLiveSuggestion({
      intensityPct: Number.isFinite(rawIntensity) ? Math.max(0, Math.min(100, rawIntensity)) : 0,
      speaking: value.speaking === true,
      interruption: value.interruption === true,
    }, getReasoningProvider(), parseRecentSamples(value.recentSamples), suggestionId);
    const registered = suggestion ? await createSuggestionRecord(suggestionId) : false;
    return NextResponse.json({
      suggestion: suggestion.slice(0, 500),
      suggestionId: registered ? suggestionId : null,
      silent: !suggestion,
      feedbackAvailable: registered,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const status =
      message === "privacy_off" ? 403 :
      message === "reasoning_provider_unavailable" ? 503 : 500;
    return NextResponse.json({ error: status === 500 ? "failed" : message }, { status });
  }
}
