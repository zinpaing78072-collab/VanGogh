/** Classic mirrored spectrum bars with falling peak caps. */
export class SpectrumVisualizer {
  constructor(canvas, palette) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.palette = palette;
    this.peaks = new Float32Array(72);
    this.mirror = true;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.peaks = new Float32Array(72);
  }

  draw(data) {
    const { ctx, width, height } = this;
    const { accent, focus } = this.palette;
    const bars = Math.min(72, Math.floor(width / 9));
    const gap = Math.max(2, Math.floor(width / bars / 5));
    const barWidth = (width - gap * (bars - 1)) / bars;
    const base = height * 0.9;
    const maxHeight = height * 0.78;

    ctx.save();
    ctx.strokeStyle = focus;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, base + 0.5);
    ctx.lineTo(width, base + 0.5);
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < bars; i += 1) {
      const bin = Math.floor(Math.pow(i / bars, 1.7) * (data.freq.length * 0.72));
      const value = (data.freq[bin] || 0) / 255;
      const barHeight = Math.max(2, value * maxHeight);
      const x = i * (barWidth + gap);
      const y = base - barHeight;

      this.peaks[i] = Math.max(this.peaks[i] * 0.965, barHeight);
      const peakY = base - this.peaks[i];

      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.22 + value * 0.68;
      ctx.fillRect(x, y, barWidth, barHeight);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = focus;
      ctx.fillRect(x, peakY, barWidth, 2);

      if (this.mirror) {
        ctx.globalAlpha = 0.08 + value * 0.18;
        ctx.fillStyle = accent;
        ctx.fillRect(x, base + 4, barWidth, barHeight * 0.18);
      }
    }
    ctx.globalAlpha = 1;
  }
}
