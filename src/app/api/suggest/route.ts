import { NextRequest, NextResponse } from "next/server";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { createLiveSuggestion } from "@/lib/layers/orchestration/live-suggestion";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const provider = getReasoningProvider();
    if (!provider) return NextResponse.json({ error: "Missing GEMINI_API_KEY" }, { status: 500 });

    const suggestion = await createLiveSuggestion({
      intensityPct: Number(body?.intensityPct) || 0,
      speaking: Boolean(body?.speaking),
      interruption: Boolean(body?.interruption),
    }, provider);
    return NextResponse.json({ suggestion: suggestion.slice(0, 180) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    if (message === "privacy_off") return NextResponse.json({ error: message }, { status: 403 });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
