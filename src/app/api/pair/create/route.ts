import { NextRequest, NextResponse } from "next/server";
import { createSession } from "@/lib/pairStore";
import { rateLimitRequest } from "@/lib/http/rate-limit";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "pair-create", 10, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  try {
    const session = createSession();
    return NextResponse.json({ sid: session.sid });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
