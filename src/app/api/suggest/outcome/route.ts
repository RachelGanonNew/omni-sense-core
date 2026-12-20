import { NextRequest, NextResponse } from "next/server";
import { getOmniContext } from "@/lib/omnisenseStore";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { recordSuggestionOutcome, type SuggestionOutcome } from "@/lib/suggestionStore";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OUTCOMES = new Set<SuggestionOutcome>(["accepted", "dismissed", "ignored"]);

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "live-suggestion-outcome", 30, 60_000);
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
  const outcome = body.outcome;
  if (!UUID_PATTERN.test(suggestionId) || typeof outcome !== "string" || !OUTCOMES.has(outcome as SuggestionOutcome)) {
    return NextResponse.json({ error: "invalid_outcome" }, { status: 400 });
  }

  if (getOmniContext().preferences?.privacyMode === "off") {
    return NextResponse.json({ error: "privacy_off" }, { status: 403 });
  }

  const result = await recordSuggestionOutcome(suggestionId, outcome as SuggestionOutcome);
  if (result === "not_found") return NextResponse.json({ error: "suggestion_not_found" }, { status: 404 });
  if (result === "expired") return NextResponse.json({ error: "suggestion_expired" }, { status: 410 });
  if (result === "already_rated") return NextResponse.json({ error: "suggestion_already_finalized" }, { status: 409 });
  if (result === "unavailable") return NextResponse.json({ error: "suggestion_store_unavailable" }, { status: 503 });

  return NextResponse.json({ ok: true, outcome });
}
