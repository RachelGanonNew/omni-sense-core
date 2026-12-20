import { NextRequest } from "next/server";
import { runAnalysisPipeline } from "@/lib/layers/orchestration/analysis-pipeline";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import type { ObservationInput } from "@/lib/layers/contracts";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { readJsonBody } from "@/lib/http/request-body";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "omni-analyze-stream", 30, 60_000);
  if (!rate.allowed) {
    return new Response(JSON.stringify({ error: "rate_limited" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rate.retryAfter) },
    });
  }

  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) {
    return new Response(JSON.stringify({ error: body.error }), {
      status: body.status,
      headers: { "Content-Type": "application/json" },
    });
  }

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
    const insight = await runAnalysisPipeline(observation, getReasoningProvider(), override);

    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(encoder.encode("event: insight\n"));
        controller.enqueue(encoder.encode("data: " + JSON.stringify(insight) + "\n\n"));
        controller.enqueue(encoder.encode("event: done\n"));
        controller.enqueue(encoder.encode("data: end\n\n"));
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "analysis_failed";
    const status = message === "privacy_off" ? 403 : 500;
    return new Response(JSON.stringify({ error: message === "privacy_off" ? message : "analysis_failed" }), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }
}
