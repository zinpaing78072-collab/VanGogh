import { uid, hashString, fileNameFromPath, isAudioName, readTextFile, downloadJSON } from '../utils.js';
import { readMetadata } from './MetadataReader.js';

const STORAGE_KEY = 'vangogh.music-player.prototype.v1';

const DEMO_TRACKS = [
  { name: 'Neon Rain', artist: 'Kairo Signal', album: 'Afterimage', genre: 'Synthwave', year: '2024', demoSeed: 3, demoDuration: 214 },
  { name: 'Slow Orbit', artist: 'Paper Meridian', album: 'Low Tide Theory', genre: 'Ambient', year: '2023', demoSeed: 7, demoDuration: 186 },
  { name: 'Glasshouse', artist: 'The Long Vega', album: 'Static Bloom', genre: 'Indie', year: '2025', demoSeed: 11, demoDuration: 238 }
];

export const SORT_OPTIONS = [
  { id: 'date-added', label: 'Date added' },
  { id: 'name', label: 'Name' },
  { id: 'artist', label: 'Artist' },
  { id: 'album', label: 'Album' },
  { id: 'genre', label: 'Genre' },
  { id: 'year', label: 'Year' },
  { id: 'path', label: 'File path' },
  { id: 'size', label: 'File size' }
];

export const DEFAULT_SETTINGS = {
  design: 'starry',
  volume: 0.8,
  rate: 1,
  repeat: 'all',
  shuffle: false,
  visualizer: 'spectrum',
  hud: true,
  visualizerQuality: 'high',
  sortBy: 'date-added',
  sortDir: 'desc',
  sidebarCollapsed: false
};

function normalizeSettings(settings = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  if (!SORT_OPTIONS.some((option) => option.id === merged.sortBy)) merged.sortBy = DEFAULT_SETTINGS.sortBy;
  if (merged.sortDir !== 'asc' && merged.sortDir !== 'desc') merged.sortDir = DEFAULT_SETTINGS.sortDir;
  return merged;
}

/** Library state: local files, saved path strings, settings and JSON I/O. */
export class MusicLibrary extends EventTarget {
  constructor() {
    super();
    this.tracks = [];
    this.paths = [];
    this.settings = { ...DEFAULT_SETTINGS };
    this.eqState = null;
    this.metadataReader = null;
    this._load();
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  setMetadataReader(reader) {
    this.metadataReader = reader;
  }

  _load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved?.tracks?.length) {
        this.tracks = saved.tracks.map((track) => ({ ...track, source: track.source || 'saved' }));
      }
      if (Array.isArray(saved?.paths)) this.paths = saved.paths;
      if (saved?.settings) this.settings = normalizeSettings(saved.settings);
      this.eqState = saved?.eq || null;
    } catch { /* corrupt state: fall through to demo library */ }
    if (!this.tracks.length) this.tracks = this._demoTracks();
    this.emit('change', { tracks: this.tracks });
  }

  _demoTracks() {
    return DEMO_TRACKS.map((track, index) => ({
      ...track,
      id: `demo-${index + 1}`,
      source: 'demo',
      demo: true,
      path: '',
      addedAt: Date.now() - index * 86400000
    }));
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.serialize()));
    } catch (error) {
      console.warn('[library] could not persist state', error);
    }
  }

  serialize() {
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      paths: this.paths,
      settings: this.settings,
      eq: this.eqState,
      tracks: this.tracks.map((track) => ({
        id: track.id,
        name: track.name,
        artist: track.artist,
        albumArtist: track.albumArtist || '',
        album: track.album,
        genre: track.genre,
        year: track.year,
        track: track.track,
        trackTotal: track.trackTotal || '',
        disk: track.disk || '',
        diskTotal: track.diskTotal || '',
        composer: track.composer || '',
        comment: track.comment || '',
        label: track.label || '',
        path: track.path || '',
        url: track.url || '',
        source: track.source,
        demo: Boolean(track.demo),
        demoSeed: track.demoSeed,
        demoDuration: track.demoDuration,
        size: track.size || 0,
        addedAt: track.addedAt
      }))
    };
  }

  /* ------------------------------------------------------------ file inputs */

  /**
   * Add audio files, reading metadata one by one.
   * `onProgress` (optional) receives `{ scanned, total, added, skipped, current,
   * path, done }` after every file so callers can show non-blocking progress.
   */
  async addFiles(fileList, { onProgress } = {}) {
    const files = [...fileList].filter((file) => isAudioName(file.name));
    const added = [];
    const total = files.length;
    let scanned = 0;
    let skipped = 0;

    const report = (current, path, done = false) => {
      if (typeof onProgress !== 'function') return;
      onProgress({
        phase: done ? 'done' : 'scanning',
        scanned,
        total,
        added: added.length,
        skipped,
        current: current || '',
        path: path || '',
        done
      });
    };

    for (const file of files) {
      const path = file.webkitRelativePath || file.path || file.name;
      const id = `track-${hashString(`${path}|${file.size}|${file.lastModified}`).toString(36)}`;
      if (this.tracks.some((track) => track.id === id)) {
        skipped += 1;
        scanned += 1;
        report(file.name, path);
        continue;
      }
      const meta = this.metadataReader
        ? await readMetadata(file, this.metadataReader)
        : await readMetadata(file, null);
      const track = {
        id,
        ...meta,
        path,
        size: file.size,
        file,
        source: 'file',
        addedAt: Date.now(),
        status: 'ready'
      };
      this.tracks.push(track);
      added.push(track);
      scanned += 1;
      report(file.name, path);
    }

    if (added.length) {
      this.save();
      this.emit('change', { tracks: this.tracks, added });
    }
    report('', '', true);
    return added;
  }

  addPaths(input, { createTracks = true } = {}) {
    let entries = [];
    const text = String(input || '').trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      entries = (Array.isArray(parsed) ? parsed : parsed.paths || [])
        .map((item) => (typeof item === 'string' ? { path: item } : item))
        .filter((item) => item?.path);
    } catch {
      entries = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => ({ path: line }));
    }

    const added = [];
    entries.forEach((entry) => {
      const path = String(entry.path || '');
      const name = entry.name || fileNameFromPath(path);
      if (!path || this.paths.some((saved) => saved.path === path)) return;
      const savedPath = {
        id: uid('path'),
        path,
        name,
        label: entry.label || '',
        addedAt: Date.now(),
        status: 'saved'
      };
      this.paths.push(savedPath);
      const id = `path-${hashString(path).toString(36)}`;
      if (createTracks && !this.tracks.some((track) => track.id === id)) {
        this.tracks.push({
          id,
          name: name.replace(/\.[^.]+$/, ''),
          artist: entry.artist || 'Saved path',
          album: entry.album || 'Local file',
          genre: '',
          year: '',
          path,
          url: /^(https?:|blob:|data:|\.\/|\/)/i.test(path) ? path : path,
          source: 'path',
          status: 'saved',
          addedAt: Date.now()
        });
      }
      added.push(savedPath);
    });

    if (added.length) {
      this.save();
      this.emit('change', { tracks: this.tracks, paths: this.paths, added });
    }
    return added;
  }

  removePath(id) {
    const index = this.paths.findIndex((entry) => entry.id === id);
    if (index < 0) return false;
    const [removed] = this.paths.splice(index, 1);
    this.tracks = this.tracks.filter((track) => !(track.source === 'path' && track.path === removed.path));
    this.save();
    this.emit('change', { tracks: this.tracks, paths: this.paths, removed });
    return true;
  }

  /** Best-effort: URL paths can be fetched directly; disk paths need a host
   * with local-file permission, otherwise the player reports the failure. */
  openSavedPaths() {
    const opened = [];
    this.paths.forEach((entry) => {
      const track = this.tracks.find((item) => item.source === 'path' && item.path === entry.path);
      if (!track) return;
      track.url = entry.path;
      track.status = 'linked';
      opened.push(track);
    });
    if (opened.length) {
      this.save();
      this.emit('change', { tracks: this.tracks });
    }
    return opened;
  }

  /* -------------------------------------------------------------- housekeep */

  removeTrack(id) {
    const removed = this.tracks.find((track) => track.id === id) || null;
    this.tracks = this.tracks.filter((track) => track.id !== id);
    if (removed?.file && removed.objectUrl) URL.revokeObjectURL(removed.objectUrl);
    if (removed?.artUrl?.startsWith('blob:')) URL.revokeObjectURL(removed.artUrl);
    this.save();
    this.emit('change', { tracks: this.tracks, removed });
    return removed;
  }

  restoreDemos() {
    const demos = this._demoTracks().filter((demo) => !this.tracks.some((track) => track.id === demo.id));
    if (!demos.length) return 0;
    this.tracks.unshift(...demos);
    this.save();
    this.emit('change', { tracks: this.tracks, added: demos });
    return demos.length;
  }

  setSort(by, dir) {
    const sortBy = SORT_OPTIONS.some((option) => option.id === by) ? by : DEFAULT_SETTINGS.sortBy;
    const sortDir = dir === 'asc' || dir === 'desc' ? dir : DEFAULT_SETTINGS.sortDir;
    if (this.settings.sortBy === sortBy && this.settings.sortDir === sortDir) return false;
    this.settings.sortBy = sortBy;
    this.settings.sortDir = sortDir;
    this.save();
    this.emit('change', { sortBy, sortDir });
    return true;
  }

  sortTracks(tracks = this.tracks) {
    const by = SORT_OPTIONS.some((option) => option.id === this.settings.sortBy)
      ? this.settings.sortBy
      : DEFAULT_SETTINGS.sortBy;
    const direction = this.settings.sortDir === 'asc' ? 1 : -1;
    const numeric = by === 'date-added' || by === 'size' || by === 'year';
    const valueFor = (track) => {
      if (by === 'date-added') return Number(track.addedAt) || 0;
      if (by === 'size') return Number(track.size) || 0;
      if (by === 'year') return Number(track.year) || 0;
      return String(track[by] || '');
    };

    return [...tracks].sort((a, b) => {
      const left = valueFor(a);
      const right = valueFor(b);
      let result = numeric
        ? left - right
        : left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
      if (!result) result = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
      return result * direction;
    });
  }

  search(query) {
    const needle = String(query || '').trim().toLowerCase();
    const matches = needle
      ? this.tracks.filter((track) => [track.name, track.artist, track.album, track.genre, track.year, track.path]
        .some((field) => String(field || '').toLowerCase().includes(needle)))
      : this.tracks;
    return this.sortTracks(matches);
  }

  /* --------------------------------------------------------------- JSON I/O */

  async importJSON(file) {
    const data = JSON.parse(await readTextFile(file));
    if (!data || typeof data !== 'object') throw new Error('Not a music-library JSON file.');
    if (Array.isArray(data.paths)) this.addPaths(data.paths.map((path) => (typeof path === 'string' ? path : path.path)).filter(Boolean).join('\n'));
    if (Array.isArray(data.tracks)) {
      const existing = new Set(this.tracks.map((track) => track.id));
      data.tracks.forEach((raw) => {
        if (!raw || typeof raw !== 'object' || existing.has(raw.id)) return;
        existing.add(raw.id);
        this.tracks.push({ ...raw, source: raw.source || 'json', status: 'saved' });
      });
    }
    if (data.settings) this.settings = normalizeSettings(data.settings);
    if (data.eq) this.eqState = data.eq;
    this.save();
    this.emit('change', { tracks: this.tracks, paths: this.paths, imported: true });
    return data;
  }

  exportJSON() {
    const data = this.serialize();
    downloadJSON('vangogh-music-library.json', data);
    return data;
  }
}
