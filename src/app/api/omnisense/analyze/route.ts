import { NextRequest, NextResponse } from "next/server";
import { runAnalysisPipeline } from "@/lib/layers/orchestration/analysis-pipeline";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import type { ObservationInput } from "@/lib/layers/contracts";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "omni-analyze", 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, {
      status: 429,
      headers: { "Retry-After": String(rate.retryAfter) },
    });
  }

  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const observation: ObservationInput = {
      audioDynamics: value.audioDynamics && typeof value.audioDynamics === "object" && !Array.isArray(value.audioDynamics)
        ? value.audioDynamics as ObservationInput["audioDynamics"] : {},
      visionHints: value.visionHints && typeof value.visionHints === "object" && !Array.isArray(value.visionHints)
        ? value.visionHints as ObservationInput["visionHints"] : {},
      transcript: typeof value.transcript === "string" ? value.transcript.slice(0, 4000) : "",
    };
    const override = typeof value.overrideSystemInstruction === "string"
      ? value.overrideSystemInstruction.slice(0, 6000) : undefined;
    const result = await runAnalysisPipeline(observation, getReasoningProvider(), override);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "analysis_failed";
    if (message === "privacy_off") return NextResponse.json({ error: message }, { status: 403 });
    return NextResponse.json({ error: "analysis_failed" }, { status: 500 });
  }
}
