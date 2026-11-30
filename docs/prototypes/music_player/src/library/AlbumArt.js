import { hashString, initials } from '../utils.js';

const PALETTES = [
  ['#FF2E97', '#00F0FF'], ['#D8A931', '#7FA6C9'], ['#A78BFA', '#FF74C8'],
  ['#C8FF4D', '#00F0FF'], ['#E08C8C', '#D2D9E1'], ['#7FA6C9', '#F4D35E']
];

/** Generated covers for tracks with no embedded artwork. */
export class AlbumArt {
  constructor() {
    this.cache = new Map();
  }

  urlFor(track) {
    if (!track) return this.placeholder('?');
    if (track.artUrl) return track.artUrl;
    const key = `${track.artist || ''}|${track.album || track.name || ''}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const url = this.placeholder(initials(track.album || track.artist || track.name || '?'), key);
    this.cache.set(key, url);
    return url;
  }

  placeholder(label, seed = label) {
    const hash = hashString(seed || label);
    const [from, to] = PALETTES[hash % PALETTES.length];
    const angle = hash % 180;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
      <defs><linearGradient id="g" gradientTransform="rotate(${angle})">
        <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
      </linearGradient></defs>
      <rect width="300" height="300" fill="#0b0b12"/>
      <rect x="18" y="18" width="264" height="264" rx="6" fill="url(#g)" opacity=".18"/>
      <circle cx="150" cy="150" r="94" fill="none" stroke="${from}" stroke-opacity=".55" stroke-width="2"/>
      <circle cx="150" cy="150" r="66" fill="none" stroke="${to}" stroke-opacity=".35" stroke-width="1"/>
      <text x="150" y="168" text-anchor="middle" font-family="ui-monospace,Menlo,monospace"
        font-size="62" font-weight="700" fill="#fff" opacity=".92">${label.replace(/[<>&]/g, '')}</text>
      <path d="M30 30h22M30 30v22M270 30h-22M270 30v22M30 270h22M30 270v-22M270 270h-22M270 270v-22"
        stroke="${to}" stroke-width="3" fill="none" opacity=".6"/>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  apply(img, track) {
    if (!img) return;
    img.src = this.urlFor(track);
    img.alt = track ? `${track.album || track.name} cover` : 'No cover';
  }
}
