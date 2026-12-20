import { NextRequest } from "next/server";
import { runAnalysisPipeline } from "@/lib/layers/orchestration/analysis-pipeline";
import { GeminiReasoningProvider } from "@/lib/layers/reasoning/gemini-provider";
import type { ObservationInput } from "@/lib/layers/contracts";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const observation: ObservationInput = {
      audioDynamics: body?.audioDynamics || {},
      visionHints: body?.visionHints || {},
      transcript: typeof body?.transcript === "string" ? body.transcript.slice(0, 4000) : "",
    };
    const apiKey = process.env.GEMINI_API_KEY;
    const provider = apiKey ? new GeminiReasoningProvider(apiKey) : null;
    const insight = await runAnalysisPipeline(observation, provider, body?.overrideSystemInstruction);

    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(encoder.encode("event: insight\n"));
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(insight)}\n\n`));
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
