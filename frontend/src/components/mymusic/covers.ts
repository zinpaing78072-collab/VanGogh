/**
 * Generated demo artwork.
 *
 * The demo library has no files, so it also has no embedded cover art. Rather
 * than ship a broken `<img>` or a placeholder icon, every album gets a stable
 * SVG cover derived from its name: the same album always paints the same hue,
 * so the dashboard, the rows and the dock agree with each other. The markup
 * stays an `<img>`, which keeps every prototype size/rounding rule working.
 */

const SIZE = 160;

/** A tiny string hash; only stability across a session matters here. */
function hueOf(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 360;
  }
  return Math.abs(hash);
}

function svgCover(seed: string, label: string): string {
  const hue = hueOf(seed);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue} 44% 34%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 28) % 360} 56% 11%)"/>` +
    `</linearGradient></defs>` +
    `<rect width="${SIZE}" height="${SIZE}" fill="url(#g)"/>` +
    `<circle cx="80" cy="80" r="54" fill="none" stroke="rgba(255,255,255,0.18)"/>` +
    `<circle cx="80" cy="80" r="37" fill="none" stroke="rgba(255,255,255,0.10)"/>` +
    `<text x="80" y="81" text-anchor="middle" dominant-baseline="middle" ` +
    `font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="44" ` +
    `font-weight="700" fill="rgba(255,255,255,0.85)">${label}</text>` +
    `</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const cache = new Map<string, string>();

/** The cover for an album (or any stable grouping label). */
export function coverSrc(seed: string): string {
  const key = seed.trim() || "Untitled";
  const cached = cache.get(key);
  if (cached) return cached;
  const letter = (key.match(/[a-z0-9]/i)?.[0] ?? "♪").toUpperCase();
  const src = svgCover(key, letter);
  cache.set(key, src);
  return src;
}

/** Artwork for an empty player slot. */
export const EMPTY_COVER = svgCover("empty-slot", "♪");
