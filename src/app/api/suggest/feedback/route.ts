import { NextRequest, NextResponse } from "next/server";
import { getOmniContext } from "@/lib/omnisenseStore";
import { appendFeedback } from "@/lib/feedbackStore";
import { rateSuggestionRecord } from "@/lib/suggestionStore";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "live-suggestion-feedback", 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const parsed = await readJsonBody(req, 4 * 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const body = parsed.value as Record<string, unknown>;
  const suggestionId = typeof body.suggestionId === "string" ? body.suggestionId : "";
  const rating = body.rating;
  const correction = body.correction;
  if (
    !UUID_PATTERN.test(suggestionId) ||
    (rating !== "up" && rating !== "down") ||
    (correction !== undefined && typeof correction !== "string")
  ) {
    return NextResponse.json({ error: "invalid_feedback" }, { status: 400 });
  }

  if (getOmniContext().preferences?.privacyMode === "off") {
    return NextResponse.json({ error: "privacy_off" }, { status: 403 });
  }

  const outcome = await rateSuggestionRecord(suggestionId, rating);
  if (outcome === "not_found") return NextResponse.json({ error: "suggestion_not_found" }, { status: 404 });
  if (outcome === "expired") return NextResponse.json({ error: "suggestion_expired" }, { status: 410 });
  if (outcome === "already_rated") return NextResponse.json({ error: "suggestion_already_rated" }, { status: 409 });
  if (outcome === "unavailable") return NextResponse.json({ error: "suggestion_store_unavailable" }, { status: 503 });

  const safeCorrection = typeof correction === "string" ? correction.trim().slice(0, 500) : "";
  const saved = appendFeedback({
    t: Date.now(),
    actionId: suggestionId,
    actionType: "live_suggestion",
    rating,
    correction: safeCorrection || undefined,
  });
  // The suggestion registry is the authoritative one-time outcome record. The
  // feedback log is an analytics projection and may be unavailable on ephemeral
  // serverless storage; do not tell the client the rating failed after it was
  // already finalized in the registry.
  return NextResponse.json({ ok: true, analyticsStored: saved }, { status: saved ? 200 : 202 });
}
