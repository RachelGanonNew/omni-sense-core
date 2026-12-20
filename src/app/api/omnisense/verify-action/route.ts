import { NextRequest, NextResponse } from "next/server";
import { appendFeedback } from "@/lib/feedbackStore";
import { agentAddEvent } from "@/lib/agentStore";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "verify-action", 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const parsed = await readJsonBody(req, 4 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const value = body as Record<string, unknown>;
  const actionId = typeof value.actionId === "string" ? value.actionId.trim() : "";
  const actionType = typeof value.actionType === "string" ? value.actionType.trim() : "unknown";
  const rating = value.rating;
  const correction = value.correction;

  if (!actionId || actionId.length > 128 ||
      !["up", "down"].includes(String(rating)) ||
      actionType.length > 40 ||
      (correction !== undefined && typeof correction !== "string")) {
    return NextResponse.json({ error: "invalid_feedback" }, { status: 400 });
  }

  const safeCorrection = typeof correction === "string"
    ? correction.trim().slice(0, 500)
    : undefined;

  const saved = appendFeedback({
    t: Date.now(),
    actionId,
    actionType: actionType || "unknown",
    rating: rating as "up" | "down",
    correction: safeCorrection || undefined,
  });
  if (!saved) return NextResponse.json({ error: "feedback_persistence_failed" }, { status: 500 });

  agentAddEvent("system", {
    kind: "autonomous.verify",
    actionId,
    actionType: actionType || "unknown",
    rating,
    correction: safeCorrection?.slice(0, 200),
  });

  return NextResponse.json({ ok: true });
}
