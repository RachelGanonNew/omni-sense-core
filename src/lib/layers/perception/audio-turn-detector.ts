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
  private turnEndEmitted = false;

  constructor(
    private readonly startThreshold = 0.06,
    private readonly stopThreshold = 0.035,
    private readonly hangoverMs = 450,
    private readonly minSpeechMs = 120,
  ) {}

  update(rms: number, now = Date.now()): AudioTurnState {
    const energy = Number.isFinite(rms) ? Math.max(0, rms) : 0;
    const speechStarted = !this.speaking && energy >= this.startThreshold;

    if (speechStarted) {
      this.speaking = true;
      this.speechStartedAt = now;
      this.lastVoiceAt = now;
      this.turnEndEmitted = false;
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
      this.turnEndEmitted = true;
      turnEnded = true;
    }

    return { speaking: this.speaking, speechStarted, turnEnded };
  }

  reset(): void {
    this.speaking = false;
    this.speechStartedAt = 0;
    this.lastVoiceAt = 0;
    this.turnEndEmitted = false;
  }
}

export function createAudioTurnDetector(): AudioTurnDetector {
  return new AudioTurnDetector();
}
