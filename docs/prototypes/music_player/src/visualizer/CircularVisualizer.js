/** Radial spectrum around the current album cover. */
export class CircularVisualizer {
  constructor(canvas, palette, albumArt) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.palette = palette;
    this.albumArt = albumArt;
    this.image = null;
    this.imageSrc = '';
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  setTrack(track) {
    const src = this.albumArt?.urlFor(track);
    if (!src || src === this.imageSrc) return;
    this.imageSrc = src;
    const image = new Image();
    image.onload = () => { if (this.imageSrc === src) this.image = image; };
    image.src = src;
    this.image = null;
  }

  draw(data, time) {
    const { ctx, width, height } = this;
    const { accent, focus, text } = this.palette;
    const cx = width / 2;
    const cy = height / 2;
    const inner = Math.min(width, height) * 0.19;
    const outer = Math.min(width, height) * 0.44;
    const bars = 96;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = focus;
    ctx.beginPath();
    ctx.arc(0, 0, inner - 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Draw the radial bars around the canvas centre, not the top-left origin.
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < bars; i += 1) {
      const bin = Math.floor((i / bars) * data.freq.length * 0.62);
      const value = (data.freq[bin] || 0) / 255;
      const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
      const length = 8 + value * (outer - inner);
      const x1 = Math.cos(angle) * (inner + 4);
      const y1 = Math.sin(angle) * (inner + 4);
      const x2 = Math.cos(angle) * (inner + 4 + length);
      const y2 = Math.sin(angle) * (inner + 4 + length);

      ctx.beginPath();
      ctx.strokeStyle = i % 3 === 0 ? accent : focus;
      ctx.globalAlpha = 0.3 + value * 0.7;
      ctx.lineWidth = Math.max(2, (Math.PI * 2 * inner) / bars - 3);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, inner - 12, 0, Math.PI * 2);
    ctx.fillStyle = '#05060c';
    ctx.fill();
    ctx.clip();
    if (this.image) {
      const size = (inner - 12) * 2;
      ctx.drawImage(this.image, cx - size / 2, cy - size / 2, size, size);
    } else {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.14 + data.bass * 0.3;
      ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = text;
      ctx.font = '600 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO COVER', cx, cy + 4);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.55 + data.energy * 0.4;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, inner - 11 + data.bass * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
