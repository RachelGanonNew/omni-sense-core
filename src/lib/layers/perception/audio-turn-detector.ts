export type AudioTurnState = {
  speaking: boolean;
  speechStarted: boolean;
  turnEnded: boolean;
};

/**
 * Lightweight browser-side VAD/turn-end heuristic based on RMS energy.
 * This is not speech recognition and cannot identify speakers or semantic turns.
 */
export class AudioTurnDetector {
  private speaking = false;
  private speechStartedAt = 0;
  private lastVoiceAt = 0;

  private readonly startThreshold: number;
  private readonly stopThreshold: number;
  private readonly hangoverMs: number;
  private readonly minSpeechMs: number;

  constructor(
    startThreshold = 0.06,
    stopThreshold = 0.035,
    hangoverMs = 450,
    minSpeechMs = 120,
  ) {
    this.startThreshold = Math.max(0.001, Math.min(1, Number.isFinite(startThreshold) ? startThreshold : 0.06));
    this.stopThreshold = Math.max(0.0001, Math.min(this.startThreshold, Number.isFinite(stopThreshold) ? stopThreshold : 0.035));
    this.hangoverMs = Math.max(100, Math.min(2_000, Number.isFinite(hangoverMs) ? hangoverMs : 450));
    this.minSpeechMs = Math.max(0, Math.min(2_000, Number.isFinite(minSpeechMs) ? minSpeechMs : 120));
  }

  update(rms: number, now = Date.now()): AudioTurnState {
    const energy = Number.isFinite(rms) ? Math.max(0, rms) : 0;
    const speechStarted = !this.speaking && energy >= this.startThreshold;

    if (speechStarted) {
      this.speaking = true;
      this.speechStartedAt = now;
      this.lastVoiceAt = now;
    } else if (this.speaking && energy >= this.stopThreshold) {
      this.lastVoiceAt = now;
    }

    let turnEnded = false;
    if (
      this.speaking &&
      now - this.lastVoiceAt >= this.hangoverMs &&
      now - this.speechStartedAt >= this.minSpeechMs
    ) {
      this.speaking = false;
      turnEnded = true;
    }

    return { speaking: this.speaking, speechStarted, turnEnded };
  }

  reset(): void {
    this.speaking = false;
    this.speechStartedAt = 0;
    this.lastVoiceAt = 0;
  }
}

export function createAudioTurnDetector(): AudioTurnDetector {
  return new AudioTurnDetector();
}
