import { NextRequest, NextResponse } from "next/server";
import { runAnalysisPipeline } from "@/lib/layers/orchestration/analysis-pipeline";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import type { ObservationInput } from "@/lib/layers/contracts";
import { allowRequest } from "@/lib/validate";

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!allowRequest(ip, "omni-analyze-frames", 400)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    const body = await req.json();
    const frames = Array.isArray(body?.frames) ? body.frames.slice(0, 12) : [];
    if (!frames.length) return NextResponse.json({ error: "frames array required" }, { status: 400 });

    const images: Array<{ mimeType: string; data: string }> = [];
    for (const frame of frames) {
      let mimeType = typeof frame?.mime === "string" ? frame.mime : "image/png";
      let data = typeof frame?.base64 === "string" ? frame.base64 : "";
      if (!data && typeof frame?.dataUrl === "string") {
        const match = frame.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
        if (match) {
          mimeType = match[1];
          data = match[2];
        }
      }
      if (data && /^image\/(png|jpeg|webp)$/i.test(mimeType)) images.push({ mimeType, data });
    }
    if (!images.length) return NextResponse.json({ error: "valid_image_frames_required" }, { status: 400 });

    const observation: ObservationInput = {
      transcript: typeof body?.transcript === "string" ? body.transcript.slice(0, 4000) : "",
      visionHints: { scene: "user-provided video frames", objects: [] },
      images,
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
