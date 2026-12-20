import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { runAgentStep } from "@/lib/agent";
import { getOmniContext } from "@/lib/omnisenseStore";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "agent-act", 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const observation = value.observation && typeof value.observation === "object" && !Array.isArray(value.observation)
      ? value.observation as Record<string, unknown> : {};
    const preferences = value.preferences && typeof value.preferences === "object" && !Array.isArray(value.preferences)
      ? value.preferences as Record<string, unknown> : undefined;
    const storedPrivacy = getOmniContext().preferences?.privacyMode;
    const requestedPrivacy = preferences?.privacyMode;
    if (storedPrivacy === "off" || requestedPrivacy === "off") {
      return NextResponse.json({ error: "privacy_off" }, { status: 403 });
    }

    const rawMaxTools = Number(value.maxTools);
    const maxTools = Number.isFinite(rawMaxTools) ? Math.max(0, Math.min(5, rawMaxTools)) : 2;
    const result = await runAgentStep({ observation, preferences, maxTools });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
