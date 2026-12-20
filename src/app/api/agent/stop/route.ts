import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { agentStop } from "@/lib/agentStore";

export async function POST(_req: NextRequest) {
  const rate = await rateLimitRequest(_req, "agent-stop", 5, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const sess = agentStop();
  if (!sess) return NextResponse.json({ error: "no_active_session" }, { status: 400 });
  return NextResponse.json({ ok: true, session: { id: sess.id, startedAt: sess.startedAt, endedAt: sess.endedAt } });
}
