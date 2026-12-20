export type FrameChangeSignal = {
  available: boolean;
  motionLevel: number;
  changed: boolean;
  sampledAt: number;
};

/**
 * Computes coarse frame-to-frame luminance change locally in the browser.
 * Pixels are downsampled in memory and never uploaded or persisted.
 * This is a scene-change/motion hint, not object recognition or pose estimation.
 */
export class FrameChangeDetector {
  private readonly canvas: HTMLCanvasElement | null;
  private readonly context: CanvasRenderingContext2D | null;
  private previous: Uint8Array | null = null;
  private lastSampleAt = 0;
  private lastSignal: FrameChangeSignal = { available: false, motionLevel: 0, changed: false, sampledAt: 0 };

  private readonly sampleIntervalMs: number;
  private readonly threshold: number;

  constructor(sampleIntervalMs = 1_000, threshold = 0.085) {
    this.sampleIntervalMs = Math.max(250, Math.min(10_000, Number.isFinite(sampleIntervalMs) ? sampleIntervalMs : 1_000));
    this.threshold = Math.max(0, Math.min(1, Number.isFinite(threshold) ? threshold : 0.085));
    if (typeof document === "undefined") {
      this.canvas = null;
      this.context = null;
      return;
    }
    this.canvas = document.createElement("canvas");
    this.canvas.width = 32;
    this.canvas.height = 18;
    this.context = this.canvas.getContext("2d", { willReadFrequently: true });
  }

  sample(video: HTMLVideoElement | null, now = Date.now()): FrameChangeSignal {
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        video.videoWidth <= 0 || video.videoHeight <= 0 || !this.context || !this.canvas) {
      // Do not reuse a stale "changed" result when the camera is unavailable.
      this.previous = null;
      this.lastSampleAt = 0;
      this.lastSignal = { available: false, motionLevel: 0, changed: false, sampledAt: now };
      return this.lastSignal;
    }
    if (now - this.lastSampleAt < this.sampleIntervalMs) {
      return this.lastSignal;
    }

    this.lastSampleAt = now;
    try {
      this.context.drawImage(video, 0, 0, this.canvas.width, this.canvas.height);
      const rgba = this.context.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
      const current = new Uint8Array(this.canvas.width * this.canvas.height);
      for (let i = 0, pixel = 0; i < rgba.length; i += 4, pixel++) {
        current[pixel] = Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]);
      }

      if (!this.previous) {
        this.previous = current;
        this.lastSignal = { available: true, motionLevel: 0, changed: false, sampledAt: now };
        return this.lastSignal;
      }

      let total = 0;
      for (let i = 0; i < current.length; i++) {
        total += Math.abs(current[i] - this.previous[i]) / 255;
      }
      const motionLevel = Math.max(0, Math.min(1, total / current.length));
      this.previous = current;
      this.lastSignal = { available: true, motionLevel: Number(motionLevel.toFixed(3)), changed: motionLevel >= this.threshold, sampledAt: now };
      return this.lastSignal;
    } catch {
      this.previous = null;
      this.lastSignal = { available: false, motionLevel: 0, changed: false, sampledAt: now };
      return this.lastSignal;
    }
  }

  reset(): void {
    this.previous = null;
    this.lastSampleAt = 0;
    this.lastSignal = { available: false, motionLevel: 0, changed: false, sampledAt: 0 };
  }
}

export function createFrameChangeDetector(): FrameChangeDetector {
  return new FrameChangeDetector();
}
