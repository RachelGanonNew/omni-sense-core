import { NextRequest, NextResponse } from "next/server";
import { agentFeedback } from "@/lib/agentStore";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "agent-feedback", 30, 60_000);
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

  const body = parsed.value as Record<string, unknown>;
  if (
    (body.falsePositive !== undefined && typeof body.falsePositive !== "boolean") ||
    (body.improved !== undefined && typeof body.improved !== "boolean") ||
    (body.falsePositive !== true && body.improved !== true)
  ) {
    return NextResponse.json({ error: "invalid_feedback" }, { status: 400 });
  }

  try {
    agentFeedback({
      falsePositive: body.falsePositive === true,
      improved: body.improved === true,
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
