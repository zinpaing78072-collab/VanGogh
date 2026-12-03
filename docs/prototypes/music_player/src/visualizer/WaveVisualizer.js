/**
 * WaveSurfer.js waveform plus a time-domain oscilloscope. WaveSurfer is
 * optional: without it the canvas draws a generated waveform from FFT bins.
 */
export class WaveVisualizer {
  constructor(canvas, host, analyzer, palette, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.host = host;
    this.analyzer = analyzer;
    this.palette = palette;
    this.onSeek = options.onSeek || (() => {});
    this.waveSurfer = null;
    this.wsReady = false;
    this.track = null;
    this.generated = new Float32Array(128);
    this._seedWave();
  }

  _seedWave() {
    for (let i = 0; i < this.generated.length; i += 1) {
      const envelope = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.07));
      this.generated[i] = envelope * (0.4 + Math.random() * 0.6);
    }
  }

  async init(WaveSurferModule) {
    const WaveSurfer = WaveSurferModule?.default || WaveSurferModule?.WaveSurfer || WaveSurferModule;
    if (!WaveSurfer || !this.host || typeof WaveSurfer.create !== 'function') return false;
    try {
      this.waveSurfer = WaveSurfer.create({
        container: this.host,
        height: 92,
        waveColor: this.palette.focus,
        progressColor: this.palette.accent,
        cursorColor: this.palette.text,
        cursorWidth: 1,
        barWidth: 2,
        barGap: 2,
        barRadius: 2,
        normalize: true,
        interact: true
      });
      this.waveSurfer.on('ready', () => { this.wsReady = true; });
      this.waveSurfer.on('error', () => { this.wsReady = false; });
      this.waveSurfer.on('interaction', (relative) => this.onSeek(relative));
      return true;
    } catch (error) {
      console.warn('[wavesurfer] falling back to canvas waveform', error);
      return false;
    }
  }

  async loadTrack(track) {
    this.track = track;
    this.wsReady = false;
    if (!this.waveSurfer || !track) return;
    try {
      if (track.file) await this.waveSurfer.loadBlob(track.file);
      else if (track.url || track.path) await this.waveSurfer.load(track.url || track.path);
    } catch {
      this.wsReady = false;
    }
  }

  setProgress(relative) {
    if (this.wsReady && this.waveSurfer && !this.waveSurfer.isPlaying?.()) {
      try { this.waveSurfer.setTime(relative * (this.waveSurfer.getDuration() || 0)); }
      catch { /* not ready */ }
    }
  }

  refreshPalette(palette) {
    this.palette = palette;
    if (!this.waveSurfer) return;
    try {
      this.waveSurfer.setOptions({
        waveColor: palette.focus,
        progressColor: palette.accent,
        cursorColor: palette.text
      });
    } catch { /* older WaveSurfer build */ }
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.waveSurfer?.setOptions?.({ width });
  }

  activate() {
    this.host?.classList.add('is-visible');
  }

  deactivate() {
    this.host?.classList.remove('is-visible');
  }

  draw(data) {
    const { ctx, width, height } = this;
    const { accent, focus } = this.palette;
    const middle = height * 0.52;
    const amplitude = height * 0.36;

    // Generated static waveform behind (or instead of) WaveSurfer.
    ctx.save();
    ctx.globalAlpha = this.wsReady ? 0.16 : 0.7;
    ctx.fillStyle = focus;
    const bars = Math.min(this.generated.length, Math.floor(width / 5));
    const barWidth = width / bars;
    for (let i = 0; i < bars; i += 1) {
      const bin = Math.floor((i / bars) * data.freq.length * 0.5);
      const live = this.analyzer?.freq?.length ? data.freq[bin] / 255 : 0;
      const value = Math.max(this.generated[i] * 0.45, live);
      const h = Math.max(2, value * amplitude);
      ctx.fillRect(i * barWidth + 1, middle - h / 2, Math.max(1, barWidth - 2), h);
    }
    ctx.restore();

    // Oscilloscope trace.
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.9;
    const step = Math.max(1, Math.floor(data.wave.length / Math.max(1, width)));
    for (let x = 0, i = 0; i < data.wave.length; i += step, x += 1) {
      const y = middle + ((data.wave[i] - 128) / 128) * amplitude * 0.85;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  destroy() {
    try { this.waveSurfer?.destroy(); } catch { /* no-op */ }
    this.waveSurfer = null;
  }
}
