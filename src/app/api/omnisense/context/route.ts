import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { getOmniContext, setOmniContext } from "@/lib/omnisenseStore";
import { readJsonBody } from "@/lib/http/request-body";

export async function GET() {
  const ctx = getOmniContext();
  return NextResponse.json({
    systemInstruction: ctx.systemInstruction,
    preferences: ctx.preferences || {},
    historySnippet: ctx.historySnippet || "",
  });
}

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "context-update", 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const body = await readJsonBody(req, 24 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  const value = body.value as Record<string, unknown>;
  const update: {
    systemInstruction?: string;
    preferences?: Record<string, unknown>;
    historySnippet?: string;
  } = {};

  if (value.systemInstruction !== undefined) {
    if (typeof value.systemInstruction !== "string" || value.systemInstruction.length > 8000) {
      return NextResponse.json({ error: "invalid_system_instruction" }, { status: 400 });
    }
    update.systemInstruction = value.systemInstruction;
  }

  if (value.historySnippet !== undefined) {
    if (typeof value.historySnippet !== "string" || value.historySnippet.length > 4000) {
      return NextResponse.json({ error: "invalid_history_snippet" }, { status: 400 });
    }
    update.historySnippet = value.historySnippet;
  }

  if (value.preferences !== undefined) {
    if (!value.preferences || typeof value.preferences !== "object" || Array.isArray(value.preferences)) {
      return NextResponse.json({ error: "invalid_preferences" }, { status: 400 });
    }
    const preferences = value.preferences as Record<string, unknown>;
    if (preferences.privacyMode !== undefined &&
        !["cloud", "local", "off"].includes(String(preferences.privacyMode))) {
      return NextResponse.json({ error: "invalid_privacy_mode" }, { status: 400 });
    }
    if (preferences.enableMemory !== undefined && typeof preferences.enableMemory !== "boolean") {
      return NextResponse.json({ error: "invalid_enable_memory" }, { status: 400 });
    }
    update.preferences = preferences;
  }

  if (!Object.keys(update).length) {
    return NextResponse.json({ error: "empty_update" }, { status: 400 });
  }

  const updated = setOmniContext(update);
  return NextResponse.json({ ok: true, context: updated });
}
