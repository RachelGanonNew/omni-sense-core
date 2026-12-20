import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { addPolicy, validatePolicySafety, Policy } from "@/lib/policyStore";
import { getOmniContext } from "@/lib/omnisenseStore";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "policy-activate", 10, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const body = await readJsonBody(req, 32 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const { id, intent, triggers, actions, safeguards, verify, ttlMs, priority } = value;
    if (!id || !intent || !triggers || !Array.isArray(actions) || ttlMs === undefined) {
      return NextResponse.json({ error: "missing_fields" }, { status: 400 });
    }

    const privacy = getOmniContext().preferences?.privacyMode || "cloud";
    if (privacy === "off") return NextResponse.json({ error: "privacy_off" }, { status: 403 });
    const requestedSafeguards = safeguards && typeof safeguards === "object" && !Array.isArray(safeguards)
      ? safeguards as Record<string, unknown> : {};
    const requestedPrivacy = requestedSafeguards.privacy;
    if (requestedPrivacy && requestedPrivacy !== privacy) {
      return NextResponse.json({ error: "policy_privacy_mismatch" }, { status: 400 });
    }

    const ttl = Number(ttlMs);
    const pol: Policy = {
      id: String(id),
      intent: String(intent),
      triggers,
      actions,
      safeguards: {
        cooldownMs: Number.isFinite(Number(requestedSafeguards.cooldownMs))
          ? Number(requestedSafeguards.cooldownMs) : 60000,
        maxFirings: Number.isFinite(Number(requestedSafeguards.maxFirings))
          ? Number(requestedSafeguards.maxFirings) : 10,
        privacy: privacy === "local" ? "local" : "cloud",
      },
      verify: verify && typeof verify === "object" && typeof (verify as Record<string, unknown>).claim === "string"
        ? { claim: String((verify as Record<string, unknown>).claim).slice(0, 500) } : undefined,
      ttlMs: ttl,
      priority: typeof priority === "number" ? priority : 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + ttl,
      fireCount: 0,
    };

    const safety = validatePolicySafety(pol);
    if (!safety.ok) return NextResponse.json({ error: safety.error }, { status: 400 });
    addPolicy(pol);
    return NextResponse.json({ ok: true, id: pol.id });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
