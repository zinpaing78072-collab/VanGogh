import { ensureAnalyser } from "../audioGraph";

/**
 * A per-frame read of the shared analyser: frequency bins, the time-domain
 * waveform, three broad bands and a bass-onset beat flag. The arrays are reused
 * so a 60 fps loop allocates nothing.
 */
export interface AudioFrame {
  freq: Uint8Array;
  wave: Uint8Array;
  bass: number;
  mid: number;
  treble: number;
  energy: number;
  peak: number;
  beat: boolean;
  beatStrength: number;
  /** True once the analyser reports any non-silent bin. */
  active: boolean;
}

const SILENT = new Uint8Array(1024);

export class AudioAnalyzer {
  private analyser: AnalyserNode | null = null;
  private freq = new Uint8Array(1024);
  private wave = new Uint8Array(2048);
  private bass = 0;
  private mid = 0;
  private treble = 0;
  private energy = 0;
  private peak = 0;
  private beat = false;
  private beatStrength = 0;
  private bassAverage = 0;
  private previousBass = 0;
  private lastBeatAt = -1e9;

  private ensure(): AnalyserNode | null {
    // Ask for the shared analyser every frame: a replaced AudioContext rebuilds
    // it, and a cached reference would keep reading a closed node.
    const next = ensureAnalyser();
    if (!next) {
      this.analyser = null;
      return null;
    }
    if (this.analyser !== next) {
      this.analyser = next;
      this.freq = new Uint8Array(next.frequencyBinCount);
      this.wave = new Uint8Array(next.fftSize);
    }
    return next;
  }

  private band(fromHz: number, toHz: number, sampleRate: number): number {
    if (this.freq.length === 0) return 0;
    const nyquist = sampleRate / 2;
    const binHz = nyquist / this.freq.length;
    const start = Math.max(0, Math.floor(fromHz / binHz));
    const end = Math.min(this.freq.length - 1, Math.ceil(toHz / binHz));
    let sum = 0;
    for (let index = start; index <= end; index += 1) sum += this.freq[index] ?? 0;
    return sum / Math.max(1, end - start + 1) / 255;
  }

  update(): AudioFrame {
    const analyser = this.ensure();
    if (analyser) {
      if (this.freq.length !== analyser.frequencyBinCount) {
        this.freq = new Uint8Array(analyser.frequencyBinCount);
      }
      if (this.wave.length !== analyser.fftSize) {
        this.wave = new Uint8Array(analyser.fftSize);
      }
      analyser.getByteFrequencyData(this.freq);
      analyser.getByteTimeDomainData(this.wave);
      const sampleRate = analyser.context.sampleRate;
      this.bass = this.band(30, 260, sampleRate);
      this.mid = this.band(260, 2200, sampleRate);
      this.treble = this.band(2200, 12000, sampleRate);
      this.energy = (this.bass + this.mid + this.treble) / 3;
      this.peak = Math.max(this.peak * 0.94, this.energy);

      const now = performance.now();
      this.bassAverage = this.bassAverage * 0.92 + this.bass * 0.08;
      const threshold = Math.max(0.05, this.bassAverage * 1.28 + 0.02);
      const rising = this.bass > this.previousBass * 1.05 + 0.01;
      this.beat = false;
      this.beatStrength = 0;
      if (this.bass > threshold && rising && now - this.lastBeatAt > 110) {
        this.beat = true;
        this.beatStrength = Math.min(
          1,
          (this.bass - this.bassAverage) / Math.max(0.05, 1 - this.bassAverage)
        );
        this.lastBeatAt = now;
      }
      this.previousBass = this.bass;
    }

    return {
      freq: this.freq.length > 0 ? this.freq : SILENT,
      wave: this.wave.length > 0 ? this.wave : SILENT,
      bass: this.bass,
      mid: this.mid,
      treble: this.treble,
      energy: this.energy,
      peak: this.peak,
      beat: this.beat,
      beatStrength: this.beatStrength,
      active: this.energy > 0.005,
    };
  }
}
