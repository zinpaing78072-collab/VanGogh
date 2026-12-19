/**
 * Banner-derived ambient tone for the profile page.
 *
 * The profile hero and the page behind it should read as one surface, whatever
 * image or clip the user picks. Two things come out of one small canvas sample:
 *
 *   - `wash`   a low-resolution thumbnail of the banner that the page blurs and
 *              stretches behind everything, so the page keeps the banner's
 *              light and colour distribution rather than one flat fill;
 *   - `tint`   the dominant saturated colour, lifted to a legible accent for
 *              the panel glow and border;
 *   - `deep`   the same hue crushed to a dark base fill, which (together with
 *              the CSS scrim) keeps text readable even for a white banner.
 *
 * Everything degrades to `null` when no canvas or image is available; the
 * caller then falls back to the active theme's backdrop.
 */

export interface BannerTint {
  /** Blurred low-res wash of the banner as a data URL, or "" if unavailable. */
  wash: string;
  /** Lifted dominant colour for glow and border accents (#rrggbb). */
  tint: string;
  /** Dark base fill derived from the banner (#rrggbb). */
  deep: string;
  /** Translucent tint for the panel border. */
  border: string;
  /** Even softer tint for the panel glow. */
  glow: string;
}

/** Sample frame size: 16:9 like the cover strip, small enough to average out detail. */
const WASH_WIDTH = 48;
const WASH_HEIGHT = 27;

/** How often a playing banner clip refreshes its ambient match. */
export const VIDEO_SAMPLE_INTERVAL_MS = 1000;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hex(rgb: Rgb): string {
  const part = (value: number) =>
    Math.round(clamp(value, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`;
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${alpha})`;
}

function rgbToHsl(rgb: Rgb): { h: number; s: number; l: number } {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let channels: [number, number, number];
  if (hue < 60) channels = [c, x, 0];
  else if (hue < 120) channels = [x, c, 0];
  else if (hue < 180) channels = [0, c, x];
  else if (hue < 240) channels = [0, x, c];
  else if (hue < 300) channels = [x, 0, c];
  else channels = [c, 0, x];
  const [r, g, b] = channels;
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/**
 * Find the banner's dominant colour from RGBA pixels.
 *
 * Pixels are bucketed at 4 bits per channel and each bucket scores
 * `count * (0.25 + saturation)`, so a large flat sky still wins while grey
 * haze and black bars lose to the colourful parts. The winning bucket's mean
 * pixel is then lifted/darkened into the three roles the page needs.
 */
export function toneFromPixels(data: Uint8ClampedArray): Omit<BannerTint, "wash"> | null {
  const buckets = new Map<number, { weight: number; r: number; g: number; b: number; count: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const alpha = data[i + 3] ?? 0;
    if (alpha < 16) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const max = Math.max(r, g, b);
    if (max < 18) continue;
    const min = Math.min(r, g, b);
    const saturation = max === 0 ? 0 : (max - min) / max;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const weight = 0.25 + saturation;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.weight += weight;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.count += 1;
    } else {
      buckets.set(key, { weight, r, g, b, count: 1 });
    }
  }
  if (buckets.size === 0) return null;

  let best: { weight: number; r: number; g: number; b: number; count: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.weight > best.weight) best = bucket;
  }
  if (!best) return null;

  const sample: Rgb = {
    r: best.r / best.count,
    g: best.g / best.count,
    b: best.b / best.count,
  };
  const { h, s, l } = rgbToHsl(sample);

  // Accent: always legible against the dark page, never neon-bright.
  const tint = hslToRgb(
    h,
    clamp(s < 0.06 ? 0 : Math.max(s, 0.46), 0, 0.92),
    clamp(l < 0.1 ? 0.6 : l, 0.58, 0.72)
  );
  // Base fill: same hue, pinned dark so light banners are clamped.
  const deep = hslToRgb(h, clamp(s < 0.06 ? 0 : Math.max(s * 0.8, 0.24), 0, 0.7), 0.115);

  return {
    tint: hex(tint),
    deep: hex(deep),
    border: rgba(tint, 0.42),
    glow: rgba(tint, 0.2),
  };
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number
): void {
  const scale = Math.max(WASH_WIDTH / sourceWidth, WASH_HEIGHT / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  ctx.drawImage(source, (WASH_WIDTH - width) / 2, (WASH_HEIGHT - height) / 2, width, height);
}

function sampleSource(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number
): BannerTint | null {
  if (typeof document === "undefined") return null;
  if (sourceWidth <= 0 || sourceHeight <= 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = WASH_WIDTH;
  canvas.height = WASH_HEIGHT;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  try {
    drawCover(ctx, source, sourceWidth, sourceHeight);
    const pixels = ctx.getImageData(0, 0, WASH_WIDTH, WASH_HEIGHT).data;
    const tone = toneFromPixels(pixels);
    if (!tone) return null;
    let wash = "";
    try {
      wash = canvas.toDataURL("image/jpeg", 0.72);
    } catch {
      /* A tainted or unsupported canvas still leaves the flat tone usable. */
    }
    return { ...tone, wash };
  } catch {
    return null;
  }
}

/** Sample a still image banner once it decodes. Resolves null on any failure. */
export function sampleImageBanner(src: string): Promise<BannerTint | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof Image === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      resolve(sampleSource(img, img.naturalWidth || img.width, img.naturalHeight || img.height));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Sample the clip's current frame; null until a frame is actually ready. */
export function sampleVideoBanner(video: HTMLVideoElement | null): BannerTint | null {
  if (!video) return null;
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return null;
  return sampleSource(video, video.videoWidth, video.videoHeight);
}
