import type { AudioFeatures, VisualContext } from "../contracts";
import { detectInteractionEvents, type InteractionEvent } from "../perception/interaction-event-detector";

export type SignalSample = {
  timestamp: number;
  audio?: AudioFeatures;
  vision?: VisualContext;
  transcript?: string;
};

export type WorldState = {
  windowStartedAt: number | null;
  updatedAt: number;
  sampleCount: number;
  events: InteractionEvent[];
  audio: AudioFeatures;
  vision: VisualContext;
  transcript: string;
  evidence: {
    hasAudio: boolean;
    hasVision: boolean;
    hasTranscript: boolean;
  };
};

/** Build a bounded, ephemeral 60-second state. No media or state is persisted here. */
export function buildWorldState(
  samples: SignalSample[],
  now = Date.now(),
  windowMs = 60_000,
): WorldState {
  const safeWindow = Math.max(1_000, Math.min(60_000, windowMs));
  const recent = samples
    .filter((sample) =>
      Number.isFinite(sample.timestamp) &&
      sample.timestamp <= now &&
      sample.timestamp >= now - safeWindow
    )
    .slice(-120)
    .sort((a, b) => a.timestamp - b.timestamp);

  const latest = recent[recent.length - 1];
  const transcripts = recent
    .map((sample) => typeof sample.transcript === "string" ? sample.transcript.trim() : "")
    .filter(Boolean)
    .slice(-8);
  const visionObjects = [...new Set(recent.flatMap((sample) =>
    Array.isArray(sample.vision?.objects)
      ? sample.vision.objects.filter((item): item is string => typeof item === "string").slice(0, 12)
      : []
  ))].slice(0, 24);

  const audioSamples = recent.map((sample) => sample.audio).filter(Boolean);
  const audio = latest?.audio || {};
  const hasAudio = audioSamples.length > 0;
  const hasVision = recent.some((sample) => Boolean(sample.vision && Object.keys(sample.vision).length));
  const hasTranscript = transcripts.length > 0;

  return {
    windowStartedAt: recent[0]?.timestamp ?? null,
    updatedAt: now,
    sampleCount: recent.length,
    events: detectInteractionEvents(recent),
    audio: {
      intensityPct: typeof audio.intensityPct === "number"
        ? Math.max(0, Math.min(100, audio.intensityPct))
        : undefined,
      speaking: typeof audio.speaking === "boolean" ? audio.speaking : undefined,
      interruption: audio.interruption === true,
    },
    vision: {
      ...(typeof latest?.vision?.scene === "string" ? { scene: latest.vision.scene.slice(0, 300) } : {}),
      ...(visionObjects.length ? { objects: visionObjects } : {}),
      ...(typeof latest?.vision?.motionLevel === "number" && Number.isFinite(latest.vision.motionLevel)
        ? { motionLevel: Math.max(0, Math.min(1, latest.vision.motionLevel)) } : {}),
      ...(typeof latest?.vision?.sceneChanged === "boolean"
        ? { sceneChanged: latest.vision.sceneChanged } : {}),
      ...(typeof latest?.vision?.sampledAt === "number" && Number.isFinite(latest.vision.sampledAt)
        ? { sampledAt: latest.vision.sampledAt } : {}),
    },
    transcript: transcripts.join(" ").slice(-2_000),
    evidence: { hasAudio, hasVision, hasTranscript },
  };
}
