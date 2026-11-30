import { clamp, extensionOf } from '../utils.js';

// 8 ms of silence, used only to make Howler create its shared AudioContext.
const PRIMER_WAV = 'data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==';

// Formats that browsers often decode in <audio> but not in decodeAudioData.
// Howler's HTML5 path is routed back into the analyser below, so the
// visualizers keep working when we leave the Web Audio decode path.
const STREAM_EXTENSIONS = new Set([
  'flac', 'wma', 'aiff', 'aif', 'mid', 'midi', 'm4a', 'aac', 'opus', 'webm'
]);
const STREAM_SIZE = 16 * 1024 * 1024;

/**
 * Playback core. Prefers Howler (Web Audio path so the analyser sees the
 * signal), falls back to a plain <audio> element, and always offers a
 * generated demo source so the visualizers can be tried without local files.
 */
export class AudioPlayer extends EventTarget {
  constructor() {
    super();
    this.ctx = null;
    this.analyser = null;
    this.inputNode = null;
    this.howler = null;
    this.sound = null;
    this.audio = null;
    this.mediaSource = null;
    this.objectUrl = null;
    this.track = null;
    this.volume = 0.8;
    this.rate = 1;
    this.muted = false;
    this.playing = false;
    this.demo = null;
    this._wiredSound = null;
    this._html5 = false;
    this._wantsPlay = false;
    this._demoFrame = null;
    this._demoStep = null;
    this._timeTimer = null;
  }

  async init(vendors = {}) {
    const NativeContext = window.AudioContext || window.webkitAudioContext;
    let ctx = NativeContext ? new NativeContext() : null;
    this.howler = vendors.howler || null;

    if (this.howler) {
      // Howler creates its AudioContext and master gain lazily on first Howl.
      // A tiny silent data-URI source primes it without touching the disk.
      if ((!this.howler.ctx || !this.howler.masterGain) && this.howler.Howl) {
        try {
          const primer = new this.howler.Howl({ src: [PRIMER_WAV], preload: false, volume: 0 });
          primer.unload();
        } catch { /* fall through to native playback */ }
      }
      if (this.howler.ctx && this.howler.masterGain) ctx = this.howler.ctx;
      else this.howler = null;
    }

    if (!ctx) {
      throw new Error('Web Audio API is not available in this browser.');
    }

    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.analyser.minDecibels = -92;
    this.analyser.maxDecibels = -12;

    if (this.howler) {
      // Howler normally wires masterGain straight to destination. Re-route it
      // through our analyser exactly once; Equalizer may rebuild this chain.
      try { this.howler.masterGain.disconnect(); } catch { /* already detached */ }
      this.inputNode = this.howler.masterGain;
      this.inputNode.connect(this.analyser);
      this.analyser.connect(ctx.destination);
      // Per-sound volume is the single source of truth. Doubling it here made
      // Howler playback quieter than the native path and the demo synth.
      this.howler.volume(1);
    } else {
      this.audio = new Audio();
      this.audio.preload = 'metadata';
      this.audio.crossOrigin = 'anonymous';
      this.mediaSource = ctx.createMediaElementSource(this.audio);
      this.inputNode = this.mediaSource;
      this.inputNode.connect(this.analyser);
      this.analyser.connect(ctx.destination);
      this._bindNativeEvents();
    }

    return this;
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _bindNativeEvents() {
    const events = {
      loadedmetadata: () => this.emit('duration', { duration: this.duration() }),
      durationchange: () => this.emit('duration', { duration: this.duration() }),
      timeupdate: () => this.emit('time', { time: this.currentTime() }),
      play: () => { this.playing = true; this._startTimeUpdates(); this.emit('play', { track: this.track }); },
      pause: () => { this.playing = false; this._stopTimeUpdates(); this.emit('pause', { track: this.track }); },
      ended: () => { this.playing = false; this._stopTimeUpdates(); this.emit('ended', { track: this.track }); },
      error: () => this.emit('error', { message: 'This file cannot be decoded by the browser.', track: this.track })
    };
    Object.entries(events).forEach(([name, handler]) => this.audio.addEventListener(name, handler));
  }

  resolveSrc(track) {
    if (!track) return '';
    if (track.file) {
      if (!track.objectUrl) track.objectUrl = URL.createObjectURL(track.file);
      return track.objectUrl;
    }
    return track.url || track.path || '';
  }

  async load(track) {
    this._stopCurrent();
    this.track = track || null;
    if (!this.track) return;

    if (this.track.demo) {
      this._startDemo(this.track);
      return;
    }

    const src = this.resolveSrc(this.track);
    if (!src) {
      this.emit('error', { message: 'No playable source is attached to this track.', track });
      return;
    }

    if (this.howler) this._loadHowler(src, track);
    else this._loadNative(src, track);

    this.emit('track', { track });
  }

  _useHtml5Source(src, track) {
    const ext = extensionOf(track.path || track.file?.name || src || track.name);
    return STREAM_EXTENSIONS.has(ext) || Number(track.size) > STREAM_SIZE;
  }

  /**
   * Howler filters sources by extension before it even creates an <audio>
   * element. Blob URLs from dropped files have no extension, so tell Howler a
   * format explicitly. Unknown codecs use a permissive alias and let the
   * browser decide whether it can decode the bytes.
   */
  _howlerFormat(src, track) {
    const ext = extensionOf(track.path || track.file?.name || track.name || src);
    if (ext && this.howler?.codecs?.(ext)) return ext;
    const mime = String(track.file?.type || '').split('/')[1]?.split(';')[0]?.toLowerCase();
    const aliases = {
      mpeg: 'mp3', mp3: 'mp3', 'x-m4a': 'm4a', m4a: 'm4a', mp4: 'mp4',
      aac: 'aac', ogg: 'ogg', 'x-flac': 'flac', flac: 'flac',
      wav: 'wav', 'x-wav': 'wav', webm: 'webm'
    };
    const candidate = aliases[mime] || mime;
    if (candidate && this.howler?.codecs?.(candidate)) return candidate;
    return 'wav';
  }

  /**
   * `html5: false` gives the analyser a Web Audio signal; some formats cannot
   * be decoded that way. On failure, retry through Howler's streaming path and
   * feed that <audio> element back into our analyser so visuals stay alive.
   */
  _loadHowler(src, track, html5 = this._useHtml5Source(src, track), allowFallback = true) {
    const sound = new this.howler.Howl({
      src: [src],
      format: [this._howlerFormat(src, track)],
      html5,
      preload: true,
      volume: this.muted ? 0 : this.volume,
      rate: this.rate,
      onload: () => {
        if (html5) this._wireHtml5Output(sound);
        this.emit('duration', { duration: sound.duration() });
        this._playWhenReady(sound);
      },
      onplay: () => {
        if (html5) this._wireHtml5Output(sound);
        this.playing = true;
        this._startTimeUpdates();
        this.emit('play', { track });
      },
      onpause: () => { this.playing = false; this._stopTimeUpdates(); this.emit('pause', { track }); },
      onstop: () => { this.playing = false; this._stopTimeUpdates(); this.emit('stop', { track }); },
      onend: () => { this.playing = false; this._stopTimeUpdates(); this.emit('ended', { track }); },
      onloaderror: (_id, error) => {
        if (html5 || !allowFallback) {
          this.emit('error', {
            message: `Could not open ${track.name}. ${error || ''}`.trim(),
            track
          });
          return;
        }
        console.warn(`[audio] Web Audio could not decode ${track.name}; retrying with Howler streaming.`, error);
        const wanted = this._wantsPlay;
        this._stopCurrent();
        this._wantsPlay = wanted;
        this._loadHowler(src, track, true, false);
      },
      onplayerror: (_id, error) => {
        if (html5 || !allowFallback) {
          this.howler.unlock?.();
          this.emit('error', {
            message: `Playback blocked for ${track.name}. ${error || ''}`.trim(),
            track
          });
          return;
        }
        this._stopCurrent();
        this._wantsPlay = true;
        this._loadHowler(src, track, true, false);
      }
    });
    this.sound = sound;
    this._html5 = html5;
    return sound;
  }

  /** Start a Howl as soon as it is loaded, if play is still wanted. */
  _playWhenReady(sound) {
    if (!sound || this.sound !== sound || !this._wantsPlay || this.demo) return;
    // Howler's `state()` is unloaded|loading|loaded; playing is `playing()`.
    // Without this guard `onload` + `play()` both schedule `sound.play()`,
    // which starts two overlapping instances (audible "double play").
    if (sound.playing?.()) return;
    const start = () => {
      if (this.sound !== sound || !this._wantsPlay) return;
      if (sound.playing?.()) return;
      if (this._html5) this._wireHtml5Output(sound);
      sound.play();
    };
    if (sound.state?.() === 'loaded') start();
    else sound.once?.('load', start);
  }

  /** Route a Howler HTML5 <audio> element through the shared analyser/EQ. */
  _wireHtml5Output(sound) {
    if (!this.howler || !this.ctx || (this._wiredSound === sound && this.mediaSource)) return;
    const node = sound._sounds?.map((entry) => entry?._node)
      .find((candidate) => typeof HTMLMediaElement !== 'undefined' && candidate instanceof HTMLMediaElement);
    if (!node || typeof this.ctx.createMediaElementSource !== 'function') return;
    try {
      this._releaseHtml5Source();
      this.mediaSource = this.ctx.createMediaElementSource(node);
      this.mediaSource.connect(this.inputNode || this.analyser);
      this._wiredSound = sound;
    } catch (error) {
      console.warn('[audio] could not attach the streaming source to the analyser', error);
    }
  }

  _releaseHtml5Source() {
    if (this.mediaSource) {
      try { this.mediaSource.disconnect(); } catch { /* already detached */ }
      this.mediaSource = null;
    }
    this._wiredSound = null;
  }

  _loadNative(src, track) {
    this.audio.src = src;
    this.audio.load();
    this.audio.volume = this.muted ? 0 : this.volume;
    this.audio.playbackRate = this.rate;
    this.audio.dataset.track = track.id;
  }

  async play() {
    if (!this.track) return;
    this._wantsPlay = true;
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* gesture may still be required */ }
    }
    if (this.demo) { this._resumeDemo(); return; }
    if (this.sound) {
      const sound = this.sound;
      if (sound.state?.() === 'unloaded') sound.load();
      this._playWhenReady(sound);
      return;
    }
    if (this.audio) {
      try { await this.audio.play(); }
      catch (error) { this.emit('error', { message: error.message, track: this.track }); }
    }
  }

  pause() {
    this._wantsPlay = false;
    if (this.demo) { this._pauseDemo(); return; }
    if (this.sound) { this.sound.pause(); return; }
    if (this.audio) this.audio.pause();
  }

  /* --------------------------------------------------------- time updates */

  /** Drive progress events; Howler does not emit a periodic `time`. */
  _startTimeUpdates() {
    if (this._timeTimer) return;
    this._emitTime();
    this._timeTimer = setInterval(() => this._emitTime(), 200);
  }

  _stopTimeUpdates() {
    if (this._timeTimer) { clearInterval(this._timeTimer); this._timeTimer = null; }
  }

  _emitTime() {
    if (!this.track) return;
    this.emit('time', { time: this.currentTime() });
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  stop() {
    this._stopCurrent();
    this.emit('stop', { track: this.track });
  }

  _stopCurrent() {
    this._stopTimeUpdates();
    if (this.demo) this._stopDemo();
    if (this.sound) { this.sound.stop(); this.sound.unload(); this.sound = null; }
    if (this.howler) this._releaseHtml5Source();
    if (this.audio) { this.audio.pause(); this.audio.currentTime = 0; this.audio.removeAttribute('src'); this.audio.load(); }
    this.playing = false;
    this._html5 = false;
    this._wantsPlay = false;
  }

  seek(seconds) {
    if (!this.track) return;
    const duration = this.duration();
    const next = clamp(seconds, 0, duration || 0);
    if (this.demo) {
      this.demo.offset = next;
      this.demo.startedAt = performance.now();
    } else if (this.sound) {
      this.sound.seek(next);
    } else if (this.audio) {
      try { this.audio.currentTime = next; } catch { /* metadata not ready */ }
    }
    this.emit('seek', { time: next });
    this.emit('time', { time: next });
  }

  seekRatio(ratio) {
    this.seek(clamp(ratio, 0, 1) * (this.duration() || 0));
  }

  currentTime() {
    if (this.demo) {
      const running = this.playing ? (performance.now() - this.demo.startedAt) / 1000 : 0;
      return clamp(this.demo.offset + running, 0, this.duration());
    }
    if (this.sound) return this.sound.seek() || 0;
    if (this.audio) return this.audio.currentTime || 0;
    return 0;
  }

  duration() {
    if (this.demo) return this.demo.duration;
    if (this.sound) return this.sound.duration() || 0;
    if (this.audio) return Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    return 0;
  }

  setVolume(value) {
    this.volume = clamp(Number(value) || 0, 0, 1);
    const effective = this.muted ? 0 : this.volume;
    if (this.sound) this.sound.volume(effective);
    if (this.audio) this.audio.volume = effective;
    if (this.demo && this.demo.gain) {
      this.demo.gain.gain.setTargetAtTime(effective * 0.32, this.ctx.currentTime, 0.04);
    }
    this.emit('volume', { volume: this.volume, muted: this.muted });
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.setVolume(this.volume);
  }

  setRate(value) {
    this.rate = clamp(Number(value) || 1, 0.5, 2);
    if (this.sound) this.sound.rate(this.rate);
    if (this.audio) this.audio.playbackRate = this.rate;
    this.emit('rate', { rate: this.rate });
  }

  getAudioNode() {
    return this.inputNode || this.analyser;
  }

  /* ------------------------------------------------------------ demo source */

  _startDemo(track) {
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.inputNode || this.analyser);

    const voices = [0, 3, 7].map((interval, index) => {
      const osc = this.ctx.createOscillator();
      const voiceGain = this.ctx.createGain();
      osc.type = ['sine', 'triangle', 'sawtooth'][index];
      voiceGain.gain.value = [0.5, 0.22, 0.12][index];
      osc.connect(voiceGain).connect(gain);
      osc.start();
      return { osc, voiceGain, interval, index };
    });

    this.demo = {
      gain,
      voices,
      duration: track.demoDuration || 214,
      offset: 0,
      startedAt: performance.now(),
      seed: track.demoSeed || 1
    };
    this.track = track;
    this.emit('track', { track });
    this.play();
  }

  _pauseDemo() {
    if (!this.demo) return;
    this.demo.offset = this.currentTime();
    this.playing = false;
    this.demo.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    cancelAnimationFrame(this._demoFrame);
    this._demoFrame = null;
    this._demoStep = null;
    this._stopTimeUpdates();
    this.emit('pause', { track: this.track });
  }

  _resumeDemo() {
    if (!this.demo) return;
    this.demo.startedAt = performance.now();
    this.playing = true;
    this.demo.gain.gain.setTargetAtTime((this.muted ? 0 : this.volume) * 0.32, this.ctx.currentTime, 0.08);
    this._scheduleDemoVoices();
    const tick = () => {
      if (!this.demo || !this.playing) return;
      const time = this.currentTime();
      if (time >= this.demo.duration) {
        this.playing = false;
        this.emit('ended', { track: this.track });
        return;
      }
      this.emit('time', { time });
      this._demoFrame = requestAnimationFrame(tick);
    };
    this._demoFrame = requestAnimationFrame(tick);
    this.emit('play', { track: this.track });
  }

  _scheduleDemoVoices() {
    clearInterval(this._demoStep);
    const update = () => {
      if (!this.demo || !this.playing) return;
      const beat = Math.floor(performance.now() / 420);
      const root = 110 + ((beat * 7 + this.demo.seed * 13) % 5) * 22;
      this.demo.voices.forEach(({ osc, interval, index }) => {
        osc.frequency.setTargetAtTime(root * Math.pow(2, interval / 12) * (index === 2 ? 2 : 1), this.ctx.currentTime, 0.09);
      });
    };
    update();
    this._demoStep = setInterval(update, 420);
  }

  _stopDemo() {
    if (!this.demo) return;
    this._stopTimeUpdates();
    clearInterval(this._demoStep);
    cancelAnimationFrame(this._demoFrame);
    this.demo.voices.forEach(({ osc }) => { try { osc.stop(); } catch { /* already stopped */ } });
    try { this.demo.gain.disconnect(); } catch { /* already detached */ }
    this.demo = null;
    this._demoFrame = null;
    this._demoStep = null;
    this.playing = false;
  }

  destroy() {
    this._stopCurrent();
    if (this.audio) this.audio.removeAttribute('src');
  }
}
