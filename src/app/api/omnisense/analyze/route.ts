import { NextRequest, NextResponse } from "next/server";
import { runAnalysisPipeline } from "@/lib/layers/orchestration/analysis-pipeline";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import type { ObservationInput } from "@/lib/layers/contracts";
import { allowRequest } from "@/lib/validate";

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!allowRequest(ip, "omni-analyze", 400)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    const body = await req.json();
    const observation: ObservationInput = {
      audioDynamics: body?.audioDynamics || {},
      visionHints: body?.visionHints || {},
      transcript: typeof body?.transcript === "string" ? body.transcript.slice(0, 4000) : "",
    };
    const provider = getReasoningProvider();
    const result = await runAnalysisPipeline(observation, provider, body?.overrideSystemInstruction);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "analysis_failed";
    if (message === "privacy_off") return NextResponse.json({ error: message }, { status: 403 });
    return NextResponse.json({ error: "analysis_failed" }, { status: 500 });
  }
}
