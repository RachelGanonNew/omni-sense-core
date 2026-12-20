import type { AudioFeatures, VisualContext } from "../contracts";
import type { SignalSample } from "../world-state/world-state";

type VisualSignalPayload = { motionLevel?: number; sceneChanged?: boolean; sampledAt?: number };

export type PerceptionEvent =
  | { id: string; sessionId: string; timestamp: number; type: "audio_signal"; payload: AudioFeatures }
  | { id: string; sessionId: string; timestamp: number; type: "visual_signal"; payload: VisualSignalPayload }
  | { id: string; sessionId: string; timestamp: number; type: "transcript_final"; payload: { text: string } };

const MAX_EVENTS = 360;
const MAX_SAMPLES = 120;
const MAX_AGE_MS = 60_000;
const MAX_FUTURE_SKEW_MS = 2_000;
const MAX_TRANSCRIPT_CHARS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/**
 * Converts untrusted transport data into a typed, bounded event batch.
 * Invalid events are dropped; client-provided identifiers are treated only as
 * correlation labels and are never used for authorization.
 */
export function normalizePerceptionEvents(
  value: unknown,
  now = Date.now(),
  sessionId = "live",
): PerceptionEvent[] {
  if (!Array.isArray(value) || !Number.isFinite(now)) return [];
  const normalized: PerceptionEvent[] = [];
  const seen = new Set<string>();

  for (const [index, raw] of value.slice(-MAX_EVENTS * 2).entries()) {
    if (!isRecord(raw)) continue;
    const timestamp = raw.timestamp;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp) ||
        timestamp < now - MAX_AGE_MS || timestamp > now + MAX_FUTURE_SKEW_MS) continue;

    const suppliedId = typeof raw.id === "string" ? raw.id.trim() : "";
    const id = suppliedId.length > 0 && suppliedId.length <= 100
      ? suppliedId
      : `evt-${timestamp}-${index}`;
    if (seen.has(id)) continue;
    seen.add(id);

    if (isRecord(raw.audio)) {
      const audio: AudioFeatures = {
        ...(typeof raw.audio.intensityPct === "number" && Number.isFinite(raw.audio.intensityPct)
          ? { intensityPct: Math.max(0, Math.min(100, raw.audio.intensityPct)) } : {}),
        ...(typeof raw.audio.speaking === "boolean" ? { speaking: raw.audio.speaking } : {}),
        ...(typeof raw.audio.interruption === "boolean" ? { interruption: raw.audio.interruption } : {}),
      };
      if (Object.keys(audio).length) {
        normalized.push({ id: `${id}:audio`, sessionId, timestamp, type: "audio_signal", payload: audio });
      }
    }

    if (isRecord(raw.vision)) {
      const visual: VisualSignalPayload = {
        ...(typeof raw.vision.motionLevel === "number" && Number.isFinite(raw.vision.motionLevel)
          ? { motionLevel: Math.max(0, Math.min(1, raw.vision.motionLevel)) } : {}),
        ...(typeof raw.vision.sceneChanged === "boolean" ? { sceneChanged: raw.vision.sceneChanged } : {}),
        ...(typeof raw.vision.sampledAt === "number" && Number.isFinite(raw.vision.sampledAt) &&
          raw.vision.sampledAt >= now - MAX_AGE_MS && raw.vision.sampledAt <= now + MAX_FUTURE_SKEW_MS
          ? { sampledAt: raw.vision.sampledAt } : {}),
      };
      if (Object.keys(visual).length) {
        normalized.push({ id: `${id}:visual`, sessionId, timestamp, type: "visual_signal", payload: visual });
      }
    }

    if (typeof raw.transcript === "string") {
      const text = raw.transcript.trim().slice(0, MAX_TRANSCRIPT_CHARS);
      if (text) normalized.push({
        id: `${id}:transcript`, sessionId, timestamp, type: "transcript_final", payload: { text },
      });
    }
  }

  return normalized
    .sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
    .slice(-MAX_EVENTS);
}

/** Fold typed events into the existing ephemeral World State sample contract. */
export function perceptionEventsToSamples(events: PerceptionEvent[]): SignalSample[] {
  const byTimestamp = new Map<number, SignalSample>();
  for (const event of events) {
    const sample = byTimestamp.get(event.timestamp) ?? { timestamp: event.timestamp };
    if (event.type === "audio_signal") sample.audio = { ...sample.audio, ...event.payload };
    if (event.type === "visual_signal") sample.vision = { ...sample.vision, ...event.payload };
    if (event.type === "transcript_final") sample.transcript = event.payload.text;
    byTimestamp.set(event.timestamp, sample);
  }
  return [...byTimestamp.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-MAX_SAMPLES);
}
