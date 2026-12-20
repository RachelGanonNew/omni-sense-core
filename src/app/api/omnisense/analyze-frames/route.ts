import { NextRequest, NextResponse } from "next/server";
import { runAnalysisPipeline } from "@/lib/layers/orchestration/analysis-pipeline";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import type { ObservationInput } from "@/lib/layers/contracts";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { readJsonBody } from "@/lib/http/request-body";

const MAX_FRAME_CHARS = 1_500_000;
const MAX_TOTAL_FRAME_CHARS = 7_000_000;

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "omni-analyze-frames", 8, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, {
      status: 429,
      headers: { "Retry-After": String(rate.retryAfter) },
    });
  }

  const body = await readJsonBody(req, 8 * 1024 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const frames = Array.isArray(value.frames) ? value.frames.slice(0, 12) : [];
    if (!frames.length) return NextResponse.json({ error: "frames array required" }, { status: 400 });

    const images: Array<{ mimeType: string; data: string }> = [];
    let totalChars = 0;
    for (const frameValue of frames) {
      if (!frameValue || typeof frameValue !== "object" || Array.isArray(frameValue)) continue;
      const frame = frameValue as Record<string, unknown>;
      let mimeType = typeof frame.mime === "string" ? frame.mime : "image/png";
      let data = typeof frame.base64 === "string" ? frame.base64 : "";

      if (!data && typeof frame.dataUrl === "string") {
        const match = frame.dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i);
        if (match) {
          mimeType = match[1];
          data = match[2];
        }
      }

      if (!/^image\/(png|jpeg|webp)$/i.test(mimeType)) continue;
      if (!data || data.length > MAX_FRAME_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0) continue;
      totalChars += data.length;
      if (totalChars > MAX_TOTAL_FRAME_CHARS) {
        return NextResponse.json({ error: "frames_payload_too_large" }, { status: 413 });
      }
      images.push({ mimeType: mimeType.toLowerCase(), data });
    }
    if (!images.length) return NextResponse.json({ error: "valid_image_frames_required" }, { status: 400 });

    const observation: ObservationInput = {
      transcript: typeof value.transcript === "string" ? value.transcript.slice(0, 4000) : "",
      visionHints: { scene: "user-provided video frames", objects: [] },
      images,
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
