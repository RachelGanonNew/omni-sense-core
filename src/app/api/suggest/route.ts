import { NextRequest, NextResponse } from "next/server";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { createLiveSuggestion } from "@/lib/layers/orchestration/live-suggestion";
import type { SignalSample } from "@/lib/layers/world-state/world-state";
import { readJsonBody } from "@/lib/http/request-body";

function parseRecentSamples(value: unknown): SignalSample[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-119).flatMap((item): SignalSample[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const sample = item as Record<string, unknown>;
    const timestamp = Number(sample.timestamp);
    if (!Number.isFinite(timestamp)) return [];
    const audioValue = sample.audio;
    const visionValue = sample.vision;
    const audio = audioValue && typeof audioValue === "object" && !Array.isArray(audioValue)
      ? audioValue as SignalSample["audio"] : undefined;
    const vision = visionValue && typeof visionValue === "object" && !Array.isArray(visionValue)
      ? visionValue as SignalSample["vision"] : undefined;
    return [{
      timestamp,
      ...(audio ? { audio: {
        intensityPct: typeof audio.intensityPct === "number" ? Math.max(0, Math.min(100, audio.intensityPct)) : undefined,
        speaking: typeof audio.speaking === "boolean" ? audio.speaking : undefined,
        interruption: audio.interruption === true,
      } } : {}),
      ...(vision ? { vision: {
        ...(typeof vision.scene === "string" ? { scene: vision.scene.slice(0, 300) } : {}),
        ...(Array.isArray(vision.objects) ? { objects: vision.objects.filter((x): x is string => typeof x === "string").slice(0, 12) } : {}),
        ...(typeof vision.motionLevel === "number" && Number.isFinite(vision.motionLevel)
          ? { motionLevel: Math.max(0, Math.min(1, vision.motionLevel)) } : {}),
        ...(typeof vision.sceneChanged === "boolean" ? { sceneChanged: vision.sceneChanged } : {}),
        ...(typeof vision.sampledAt === "number" && Number.isFinite(vision.sampledAt)
          ? { sampledAt: vision.sampledAt } : {}),
      } } : {}),
      ...(typeof sample.transcript === "string" ? { transcript: sample.transcript.slice(0, 500) } : {}),
    }];
  });
}

export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const value = body.value as Record<string, unknown>;
    const rawIntensity = Number(value.intensityPct);
    const suggestion = await createLiveSuggestion({
      intensityPct: Number.isFinite(rawIntensity) ? Math.max(0, Math.min(100, rawIntensity)) : 0,
      speaking: value.speaking === true,
      interruption: value.interruption === true,
    }, getReasoningProvider(), parseRecentSamples(value.recentSamples));
    return NextResponse.json({ suggestion: suggestion.slice(0, 500), silent: !suggestion });
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const status =
      message === "privacy_off" ? 403 :
      message === "reasoning_provider_unavailable" ? 503 : 500;
    return NextResponse.json({ error: status === 500 ? "failed" : message }, { status });
  }
}
