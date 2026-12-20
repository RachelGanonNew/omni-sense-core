import { NextRequest, NextResponse } from "next/server";
import { getSession, upsertSession } from "@/lib/pairStore";
import { isValidPairSessionId, parsePairDescription } from "@/lib/pairValidation";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "pair-offer", 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const parsed = await readJsonBody(req, 32 * 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const value = body as Record<string, unknown>;
  if (!isValidPairSessionId(value.sid)) {
    return NextResponse.json({ error: "invalid_session" }, { status: 400 });
  }
  const offer = parsePairDescription(value.offer, "offer");
  if (!offer) return NextResponse.json({ error: "invalid_offer" }, { status: 400 });

  const session = getSession(value.sid);
  if (!session) return NextResponse.json({ error: "not_found" }, { status: 404 });
  session.offer = offer;
  upsertSession(session);
  return NextResponse.json({ ok: true });
}
