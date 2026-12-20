import type { SignalSample } from "../world-state/world-state";

export type InteractionEventKind =
  | "speech_started"
  | "speech_ended"
  | "high_intensity"
  | "interruption_signal"
  | "visual_change"
  | "transcript_observed";

export type InteractionEvent = {
  id: string;
  timestamp: number;
  kind: InteractionEventKind;
  evidence: string;
};

const MAX_INTERACTION_EVENTS = 24;
const HIGH_INTENSITY_THRESHOLD = 82;

/**
 * Derives a bounded timeline of observable transitions from normalized samples.
 * It does not identify speakers or infer emotions, intent, or social meaning.
 */
export function detectInteractionEvents(samples: readonly SignalSample[]): InteractionEvent[] {
  const ordered = [...samples]
    .filter((sample) => Number.isFinite(sample.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);
  const events: InteractionEvent[] = [];
  let previousSpeaking: boolean | undefined;
  let previousHighIntensity = false;
  let previousInterruption = false;
  let previousSceneChanged = false;
  let previousTranscript = "";

  const emit = (timestamp: number, kind: InteractionEventKind, evidence: string) => {
    events.push({
      id: `interaction-${timestamp}-${kind}-${events.length}`,
      timestamp,
      kind,
      evidence: evidence.slice(0, 160),
    });
  };

  for (const sample of ordered) {
    const audio = sample.audio;
    if (typeof audio?.speaking === "boolean") {
      if (previousSpeaking === undefined && audio.speaking) {
        emit(sample.timestamp, "speech_started", "Speech activity detected.");
      } else if (previousSpeaking === false && audio.speaking) {
        emit(sample.timestamp, "speech_started", "Speech activity changed from inactive to active.");
      } else if (previousSpeaking === true && !audio.speaking) {
        emit(sample.timestamp, "speech_ended", "Speech activity changed from active to inactive.");
      }
      previousSpeaking = audio.speaking;
    }

    const highIntensity = audio?.speaking === true &&
      typeof audio.intensityPct === "number" &&
      audio.intensityPct >= HIGH_INTENSITY_THRESHOLD;
    if (highIntensity && !previousHighIntensity) {
      emit(sample.timestamp, "high_intensity", "Speaking intensity crossed the configured threshold.");
    }
    previousHighIntensity = highIntensity;

    const interruption = audio?.interruption === true;
    if (interruption && !previousInterruption) {
      emit(sample.timestamp, "interruption_signal", "An interruption flag was supplied by the audio signal source.");
    }
    previousInterruption = interruption;

    const sceneChanged = sample.vision?.sceneChanged === true;
    if (sceneChanged && !previousSceneChanged) {
      emit(sample.timestamp, "visual_change", "A local frame-change detector reported a scene change.");
    }
    previousSceneChanged = sceneChanged;

    const transcript = typeof sample.transcript === "string" ? sample.transcript.trim() : "";
    if (transcript && transcript !== previousTranscript) {
      emit(sample.timestamp, "transcript_observed", `Transcript text observed: ${transcript.slice(0, 100)}`);
    }
    if (transcript) previousTranscript = transcript;
  }

  return events.slice(-MAX_INTERACTION_EVENTS);
}
