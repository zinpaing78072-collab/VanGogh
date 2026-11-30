/** Bass-driven particle field, synced to bass onsets from the analyser. */
export class ParticleVisualizer {
  constructor(canvas, palette) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.palette = palette;
    this.particles = [];
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  _spawn(count, energy) {
    const { accent, focus } = this.palette;
    const cx = this.width / 2;
    const cy = this.height / 2;
    for (let i = 0; i < count && this.particles.length < 320; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.min(this.width, this.height) * (0.03 + Math.random() * 0.12);
      const speed = 1.2 + energy * 7 + Math.random() * 1.5;
      this.particles.push({
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        size: 1 + Math.random() * (2 + energy * 5),
        color: Math.random() > 0.45 ? accent : focus
      });
    }
  }

  draw(data, time, delta = 16) {
    const { ctx, width, height } = this;
    const scale = Math.min(2, Math.max(0.25, delta / 16));
    const bass = Math.max(0, data.bass || 0);
    const mid = Math.max(0, data.mid || 0);
    const energy = Math.max(0, data.energy || 0);

    // Onset: a real beat in the song. `beat` comes from AudioAnalyzer; fall
    // back to a bass threshold so nothing breaks if it isn't present.
    const beat = data.beat ?? (bass > 0.18);
    const beatStrength = data.beatStrength ?? Math.min(1, bass);
    const spawnFromAudio = Math.floor(bass * 9) + Math.floor(mid * 3) + (energy > 0.12 ? 1 : 0);
    const spawnOnBeat = beat ? 10 + Math.floor(beatStrength * 16) : 0;
    this._spawn(spawnFromAudio + spawnOnBeat, Math.max(bass, beatStrength * 0.8));

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(4, 4, 10, 0.18)';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const ring = Math.min(width, height) * 0.12;
    ctx.strokeStyle = this.palette.accent;
    ctx.globalAlpha = 0.2 + mid * 0.5 + (beat ? 0.35 : 0);
    ctx.lineWidth = beat ? 2 : 1;
    ctx.beginPath();
    ctx.arc(cx, cy, ring + bass * ring * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    const gravity = 0.0008 * scale;
    this.particles = this.particles.filter((p) => p.life > 0.02);
    this.particles.forEach((p) => {
      p.x += p.vx * scale;
      p.y += p.vy * scale;
      p.vx *= 0.992;
      p.vy *= 0.992;
      p.vy += gravity;
      p.life -= 0.006 * scale;
      ctx.globalAlpha = Math.max(0, p.life) * 0.9;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  activate() {
    // Keep the manager's device-pixel-ratio transform intact; resetting it
    // here made every mode after particles draw at the wrong scale.
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.particles = [];
  }
}
