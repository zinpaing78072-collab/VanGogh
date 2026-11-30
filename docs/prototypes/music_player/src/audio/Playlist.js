import { shuffled } from '../utils.js';

/** Queue semantics: shuffle order, previous history and three repeat modes. */
export class Playlist extends EventTarget {
  constructor(tracks = []) {
    super();
    this.tracks = [];
    this.currentId = null;
    this.shuffle = false;
    this.repeat = 'all'; // off | all | one
    this.history = [];
    this.order = [];
    this.setTracks(tracks, false);
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  get current() {
    return this.tracks.find((track) => track.id === this.currentId) || null;
  }

  get index() {
    return this.tracks.findIndex((track) => track.id === this.currentId);
  }

  setTracks(tracks, notify = true) {
    this.tracks = [...tracks];
    this._rebuildOrder();
    if (!this.tracks.some((track) => track.id === this.currentId)) {
      this.currentId = this.tracks[0]?.id || null;
      if (notify) this.emit('select', { track: this.current });
    }
    if (notify) this.emit('change', { tracks: this.tracks });
  }

  add(tracks) {
    const incoming = Array.isArray(tracks) ? tracks : [tracks];
    const known = new Set(this.tracks.map((track) => track.id));
    const fresh = incoming.filter((track) => track && !known.has(track.id));
    if (!fresh.length) return 0;
    this.tracks.push(...fresh);
    if (!this.currentId) this.currentId = fresh[0].id;
    this._rebuildOrder();
    this.emit('change', { tracks: this.tracks, added: fresh });
    return fresh.length;
  }

  remove(id) {
    const index = this.tracks.findIndex((track) => track.id === id);
    if (index < 0) return null;
    const [removed] = this.tracks.splice(index, 1);
    this.history = this.history.filter((entry) => entry !== id);
    if (this.currentId === id) {
      this.currentId = this.tracks[Math.min(index, this.tracks.length - 1)]?.id || null;
      this.emit('select', { track: this.current });
    }
    this._rebuildOrder();
    this.emit('change', { tracks: this.tracks, removed });
    return removed;
  }

  clear() {
    this.tracks = [];
    this.currentId = null;
    this.history = [];
    this.order = [];
    this.emit('change', { tracks: [] });
    this.emit('select', { track: null });
  }

  move(id, delta) {
    const from = this.tracks.findIndex((track) => track.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= this.tracks.length) return false;
    [this.tracks[from], this.tracks[to]] = [this.tracks[to], this.tracks[from]];
    this.emit('change', { tracks: this.tracks });
    return true;
  }

  select(id) {
    if (!this.tracks.some((track) => track.id === id)) return null;
    if (this.currentId && this.currentId !== id) this.history.push(this.currentId);
    this.currentId = id;
    this.emit('select', { track: this.current });
    return this.current;
  }

  next({ auto = false } = {}) {
    if (!this.tracks.length) return null;
    if (auto && this.repeat === 'one') return this.current;

    let nextTrack = null;
    if (this.shuffle) {
      const position = this.order.indexOf(this.currentId);
      const candidate = this.order[position + 1];
      if (candidate) nextTrack = this.tracks.find((track) => track.id === candidate);
      if (!nextTrack) {
        if (!auto || this.repeat === 'all') {
          this.order = shuffled(this.tracks.map((track) => track.id)).filter((id) => id !== this.currentId);
          nextTrack = this.tracks.find((track) => track.id === this.order[0]);
        }
      }
    } else {
      const index = this.index;
      const nextIndex = index + 1;
      if (nextIndex < this.tracks.length) nextTrack = this.tracks[nextIndex];
      else if (!auto || this.repeat === 'all') nextTrack = this.tracks[0];
    }

    if (!nextTrack) return null;
    if (this.currentId) this.history.push(this.currentId);
    this.currentId = nextTrack.id;
    this.emit('select', { track: nextTrack });
    return nextTrack;
  }

  prev() {
    if (!this.tracks.length) return null;
    let previous = null;
    const last = this.history.pop();
    if (last) previous = this.tracks.find((track) => track.id === last);
    if (!previous) {
      const index = this.index;
      previous = this.tracks[index - 1] || (this.repeat === 'all' ? this.tracks[this.tracks.length - 1] : this.tracks[index]);
    }
    this.currentId = previous.id;
    this.emit('select', { track: previous });
    return previous;
  }

  setShuffle(value) {
    this.shuffle = Boolean(value);
    this._rebuildOrder();
    this.emit('mode', { shuffle: this.shuffle, repeat: this.repeat });
  }

  setRepeat(mode) {
    const modes = ['off', 'all', 'one'];
    this.repeat = modes.includes(mode) ? mode : 'all';
    this.emit('mode', { shuffle: this.shuffle, repeat: this.repeat });
  }

  cycleRepeat() {
    const modes = ['off', 'all', 'one'];
    this.setRepeat(modes[(modes.indexOf(this.repeat) + 1) % modes.length]);
    return this.repeat;
  }

  _rebuildOrder() {
    const ids = this.tracks.map((track) => track.id);
    this.order = this.shuffle ? shuffled(ids) : ids;
  }

  serialize() {
    return {
      currentId: this.currentId,
      shuffle: this.shuffle,
      repeat: this.repeat,
      ids: this.tracks.map((track) => track.id)
    };
  }
}
