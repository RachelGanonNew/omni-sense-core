import { NextRequest, NextResponse } from "next/server";
import { agentAddEvent } from "@/lib/agentStore";
import { readJsonBody } from "@/lib/http/request-body";
import { rateLimitRequest } from "@/lib/http/rate-limit";

const MAX_DETAILS_BYTES = 4 * 1024;
const MAX_EVENT_AGE_MS = 5 * 60_000;
const MAX_FUTURE_SKEW_MS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

// POST /api/events
// Accepts a small, structured detection event. Client timestamps are metadata,
// never identity or authorization; the server timestamps the stored event.
export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "events", 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const parsed = await readJsonBody(req, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  const body = parsed.value;
  if (!isRecord(body)) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const kind = typeof body.kind === "string" ? body.kind.trim() : "";
  if (!kind || kind.length > 64 || !/^[a-zA-Z0-9._:-]+$/.test(kind)) {
    return NextResponse.json({ error: "invalid_kind" }, { status: 400 });
  }

  const at = body.at === undefined ? Date.now() : body.at;
  const now = Date.now();
  if (typeof at !== "number" || !Number.isFinite(at) ||
      at < now - MAX_EVENT_AGE_MS || at > now + MAX_FUTURE_SKEW_MS) {
    return NextResponse.json({ error: "invalid_timestamp" }, { status: 400 });
  }

  const details = body.details === undefined ? {} : body.details;
  if (!isRecord(details)) {
    return NextResponse.json({ error: "invalid_details" }, { status: 400 });
  }

  let serializedDetails: string;
  try {
    serializedDetails = JSON.stringify(details);
  } catch {
    return NextResponse.json({ error: "invalid_details" }, { status: 400 });
  }
  if (new TextEncoder().encode(serializedDetails).byteLength > MAX_DETAILS_BYTES) {
    return NextResponse.json({ error: "details_too_large" }, { status: 413 });
  }

  agentAddEvent("system", {
    detection: {
      kind,
      at,
      details,
    },
  });
  return NextResponse.json({ ok: true });
}
