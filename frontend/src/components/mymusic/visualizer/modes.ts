import type { AudioFrame } from "./analyzer";

export interface Palette {
  accent: string;
  focus: string;
  text: string;
}

export interface DrawView {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  palette: Palette;
}

/** Classic mirrored spectrum bars with falling peak caps. */
export function drawSpectrum(view: DrawView, data: AudioFrame): void {
  const { ctx, width, height, palette } = view;
  const bars = Math.max(8, Math.min(72, Math.floor(width / 9)));
  const gap = Math.max(2, Math.floor(width / bars / 5));
  const barWidth = (width - gap * (bars - 1)) / bars;
  const base = height * 0.9;
  const maxHeight = height * 0.78;

  ctx.save();
  ctx.strokeStyle = palette.focus;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, base + 0.5);
  ctx.lineTo(width, base + 0.5);
  ctx.stroke();
  ctx.restore();

  for (let index = 0; index < bars; index += 1) {
    const bin = Math.floor(Math.pow(index / bars, 1.7) * (data.freq.length * 0.72));
    const value = (data.freq[bin] ?? 0) / 255;
    const barHeight = Math.max(2, value * maxHeight);
    const x = index * (barWidth + gap);
    const y = base - barHeight;

    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.22 + value * 0.68;
    ctx.fillRect(x, y, barWidth, barHeight);

    ctx.globalAlpha = 0.08 + value * 0.18;
    ctx.fillStyle = palette.accent;
    ctx.fillRect(x, base + 4, barWidth, barHeight * 0.18);
  }
  ctx.globalAlpha = 1;
}

/** Radial spectrum around the current album cover. */
export function drawCircular(
  view: DrawView,
  data: AudioFrame,
  cover: HTMLImageElement | null
): void {
  const { ctx, width, height, palette } = view;
  const cx = width / 2;
  const cy = height / 2;
  const inner = Math.min(width, height) * 0.19;
  const outer = Math.min(width, height) * 0.44;
  const bars = 96;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = palette.focus;
  ctx.beginPath();
  ctx.arc(0, 0, inner - 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  for (let index = 0; index < bars; index += 1) {
    const bin = Math.floor((index / bars) * data.freq.length * 0.62);
    const value = (data.freq[bin] ?? 0) / 255;
    const angle = (index / bars) * Math.PI * 2 - Math.PI / 2;
    const length = 8 + value * (outer - inner);
    const x1 = Math.cos(angle) * (inner + 4);
    const y1 = Math.sin(angle) * (inner + 4);
    const x2 = Math.cos(angle) * (inner + 4 + length);
    const y2 = Math.sin(angle) * (inner + 4 + length);

    ctx.beginPath();
    ctx.strokeStyle = index % 3 === 0 ? palette.accent : palette.focus;
    ctx.globalAlpha = 0.3 + value * 0.7;
    ctx.lineWidth = Math.max(2, ((Math.PI * 2 * inner) / bars) - 3);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, inner - 12, 0, Math.PI * 2);
  ctx.fillStyle = "#05060c";
  ctx.fill();
  ctx.clip();
  if (cover && cover.complete && cover.naturalWidth > 0) {
    const size = (inner - 12) * 2;
    ctx.drawImage(cover, cx - size / 2, cy - size / 2, size, size);
  } else {
    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.14 + data.bass * 0.3;
    ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = palette.text;
    ctx.font = "600 12px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText("NO COVER", cx, cy + 4);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = palette.accent;
  ctx.globalAlpha = 0.55 + data.energy * 0.4;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, inner - 11 + data.bass * 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Static envelope bars plus a live oscilloscope trace. */
export function drawWaveform(
  view: DrawView,
  data: AudioFrame,
  envelope: Float32Array,
  waveSurferReady: boolean
): void {
  const { ctx, width, height, palette } = view;
  const middle = height * 0.52;
  const amplitude = height * 0.36;

  ctx.save();
  ctx.globalAlpha = waveSurferReady ? 0.16 : 0.7;
  ctx.fillStyle = palette.focus;
  const bars = Math.max(1, Math.min(envelope.length, Math.floor(width / 5)));
  const barWidth = width / bars;
  for (let index = 0; index < bars; index += 1) {
    const bin = Math.floor((index / bars) * data.freq.length * 0.5);
    const live = data.freq.length > 0 ? (data.freq[bin] ?? 0) / 255 : 0;
    const value = Math.max((envelope[index] ?? 0) * 0.45, live);
    const barHeight = Math.max(2, value * amplitude);
    ctx.fillRect(index * barWidth + 1, middle - barHeight / 2, Math.max(1, barWidth - 2), barHeight);
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = 0.9;
  const step = Math.max(1, Math.floor(data.wave.length / Math.max(1, width)));
  for (let x = 0, index = 0; index < data.wave.length; index += step, x += 1) {
    const y = middle + (((data.wave[index] ?? 128) - 128) / 128) * amplitude * 0.85;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  color: string;
}

/** Bass-driven particle field with trails and an onset burst. */
export class ParticleField {
  private particles: Particle[] = [];

  reset(): void {
    this.particles = [];
  }

  draw(view: DrawView, data: AudioFrame, delta: number): void {
    const { ctx, width, height, palette } = view;
    const scale = Math.min(2, Math.max(0.25, delta / 16));
    const bass = Math.max(0, data.bass);
    const mid = Math.max(0, data.mid);
    const energy = Math.max(0, data.energy);
    const beat = data.beat || bass > 0.18;
    const beatStrength = data.beat ? data.beatStrength : Math.min(1, bass);
    const spawn = Math.floor(bass * 9) + Math.floor(mid * 3) + (energy > 0.12 ? 1 : 0);
    const burst = beat ? 10 + Math.floor(beatStrength * 16) : 0;
    this.spawn(spawn + burst, Math.max(bass, beatStrength * 0.8));

    // Trails: a translucent wash instead of a full clear.
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgba(4, 4, 10, 0.22)";
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = "lighter";
    const cx = width / 2;
    const cy = height / 2;
    const ring = Math.min(width, height) * 0.12;
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.2 + mid * 0.5 + (beat ? 0.35 : 0);
    ctx.lineWidth = beat ? 2 : 1;
    ctx.beginPath();
    ctx.arc(cx, cy, ring + bass * ring * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    this.particles = this.particles.filter((particle) => particle.life > 0.02);
    for (const particle of this.particles) {
      particle.x += particle.vx * scale;
      particle.y += particle.vy * scale;
      particle.vx *= 0.992;
      particle.vy *= 0.992;
      particle.vy += 0.0008 * scale;
      particle.life -= 0.006 * scale;
      ctx.globalAlpha = Math.max(0, particle.life) * 0.9;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * particle.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private spawn(count: number, energy: number): void {
    const width = this.width;
    const height = this.height;
    const accent = this.accent;
    const focus = this.focus;
    if (width <= 0 || height <= 0) return;
    const cx = width / 2;
    const cy = height / 2;
    for (let index = 0; index < count && this.particles.length < 320; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.min(width, height) * (0.03 + Math.random() * 0.12);
      const speed = 1.2 + energy * 7 + Math.random() * 1.5;
      this.particles.push({
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        size: 1 + Math.random() * (2 + energy * 5),
        color: Math.random() > 0.45 ? accent : focus,
      });
    }
  }

  private width = 0;
  private height = 0;
  private accent = "#d8a931";
  private focus = "#7fa6c9";

  /** The spawn origin and palette follow the current stage size and skin. */
  configure(width: number, height: number, palette: Palette): void {
    this.width = width;
    this.height = height;
    this.accent = palette.accent;
    this.focus = palette.focus;
  }
}

/** 3D wireframe fallback when Three.js cannot start (no WebGL). */
export function drawWireframe(view: DrawView, data: AudioFrame, time: number): void {
  const { ctx, width, height, palette } = view;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * (0.24 + data.bass * 0.08);
  const rotation = time * 0.00025;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.strokeStyle = palette.focus;
  ctx.globalAlpha = 0.62;
  ctx.lineWidth = 1;
  for (let ring = -4; ring <= 4; ring += 1) {
    ctx.beginPath();
    ctx.ellipse(
      0,
      ring * radius * 0.16,
      radius * Math.cos(ring * 0.24),
      radius * 0.28,
      rotation * 2,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }
  ctx.rotate(rotation * 1.7);
  ctx.strokeStyle = palette.accent;
  ctx.globalAlpha = 0.85;
  for (let index = 0; index < 12; index += 1) {
    ctx.rotate((Math.PI * 2) / 12);
    ctx.beginPath();
    ctx.moveTo(radius * 0.3, 0);
    ctx.lineTo(radius * (1 + data.treble * 0.3), 0);
    ctx.stroke();
  }
  ctx.restore();
}

/** A canvas stand-in for a MilkDrop preset when Butterchurn is unavailable. */
export function drawMilkdropFallback(
  view: DrawView,
  data: AudioFrame,
  time: number,
  presetName: string
): void {
  const { ctx, width, height, palette } = view;
  const cx = width / 2;
  const cy = height / 2;
  const seed = [...presetName].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  const rings = 7;
  const spokes = 96;
  const maxRadius = Math.min(width, height) * 0.48;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = "lighter";
  ctx.rotate(time * 0.00008 * ((seed % 3) + 1));
  for (let ring = 1; ring <= rings; ring += 1) {
    const baseRadius = (ring / rings) * maxRadius;
    for (let index = 0; index < spokes; index += 1) {
      const bin = Math.floor((index / spokes) * data.freq.length * 0.55);
      const value = (data.freq[bin] ?? 0) / 255;
      const angle = (index / spokes) * Math.PI * 2 + ring * 0.18;
      const length = 6 + value * 42 * (1 - ring / (rings + 2));
      ctx.strokeStyle = ring % 2 ? palette.accent : palette.focus;
      ctx.globalAlpha = 0.1 + value * 0.55;
      ctx.lineWidth = Math.max(1, 3 - ring * 0.25);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * baseRadius, Math.sin(angle) * baseRadius);
      ctx.lineTo(
        Math.cos(angle) * (baseRadius + length),
        Math.sin(angle) * (baseRadius + length)
      );
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = palette.text;
  ctx.font = "10px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${presetName} · canvas fallback`, 0, maxRadius + 22);
  ctx.restore();
}
