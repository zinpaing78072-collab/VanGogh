/** Shared analyser readout: frequency bins, waveform, three broad bands and beat. */
export class AudioAnalyzer {
  constructor(player) {
    this.player = player;
    this.analyser = player.analyser;
    this.freq = new Uint8Array(this.analyser ? this.analyser.frequencyBinCount : 0);
    this.wave = new Uint8Array(this.analyser ? this.analyser.fftSize : 0);
    this.bass = 0;
    this.mid = 0;
    this.treble = 0;
    this.energy = 0;
    this.peak = 0;
    // Beat tracking: a bass onset above the recent running average.
    this.beat = false;
    this.beatStrength = 0;
    this._bassAvg = 0;
    this._lastBeatAt = -1e9;
    this._prevBass = 0;
  }

  _band(fromHz, toHz) {
    if (!this.analyser) return 0;
    const nyquist = this.player.ctx.sampleRate / 2;
    const binHz = nyquist / this.freq.length;
    const start = Math.max(0, Math.floor(fromHz / binHz));
    const end = Math.min(this.freq.length - 1, Math.ceil(toHz / binHz));
    let sum = 0;
    for (let i = start; i <= end; i += 1) sum += this.freq[i];
    return sum / Math.max(1, end - start + 1) / 255;
  }

  update() {
    if (!this.analyser) return this;
    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.wave);
    this.bass = this._band(30, 260);
    this.mid = this._band(260, 2200);
    this.treble = this._band(2200, 12000);
    this.energy = (this.bass + this.mid + this.treble) / 3;
    this.peak = Math.max(this.peak * 0.94, this.energy);

    const now = performance.now();
    // Running average of bass; a onset must exceed it clearly and not retrigger
    // on the same slope. `_prevBass` dampens flat sustains.
    this._bassAvg = this._bassAvg * 0.92 + this.bass * 0.08;
    const threshold = Math.max(0.05, this._bassAvg * 1.28 + 0.02);
    const rising = this.bass > this._prevBass * 1.05 + 0.01;
    this.beat = false;
    this.beatStrength = 0;
    if (this.bass > threshold && rising && now - this._lastBeatAt > 110) {
      this.beat = true;
      this.beatStrength = Math.min(1, (this.bass - this._bassAvg) / Math.max(0.05, 1 - this._bassAvg));
      this._lastBeatAt = now;
    }
    this._prevBass = this.bass;
    return this;
  }

  snapshot() {
    return {
      freq: this.freq,
      wave: this.wave,
      bass: this.bass,
      mid: this.mid,
      treble: this.treble,
      energy: this.energy,
      peak: this.peak,
      beat: this.beat,
      beatStrength: this.beatStrength
    };
  }
}
