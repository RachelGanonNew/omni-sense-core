import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/pairStore";
import { isValidPairSessionId } from "@/lib/pairValidation";
import { rateLimitRequest } from "@/lib/http/rate-limit";

export async function GET(req: NextRequest) {
  const rate = await rateLimitRequest(req, "pair-state", 90, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const sid = new URL(req.url).searchParams.get("sid");
  if (!isValidPairSessionId(sid)) {
    return NextResponse.json({ error: "invalid_session" }, { status: 400 });
  }

  const session = getSession(sid);
  if (!session) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({
    sid: session.sid,
    offer: session.offer || null,
    answer: session.answer || null,
  });
}
