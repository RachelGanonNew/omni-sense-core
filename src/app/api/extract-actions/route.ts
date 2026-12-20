import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { extractActionItems } from "@/lib/layers/orchestration/action-extraction";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "extract-actions", 10, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  const notesText = (body.value as Record<string, unknown>).notesText;
  if (typeof notesText !== "string" || !notesText.trim()) {
    return NextResponse.json({ error: "notesText required" }, { status: 400 });
  }

  try {
    const result = await extractActionItems(notesText, getReasoningProvider());
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const status =
      message === "privacy_off" ? 403 :
      message === "reasoning_provider_unavailable" ? 503 : 500;
    return NextResponse.json({ error: status === 500 ? "failed" : message }, { status });
  }
}
