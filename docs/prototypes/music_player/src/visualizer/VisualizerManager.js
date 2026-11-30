import { SpectrumVisualizer } from './SpectrumVisualizer.js';
import { WaveVisualizer } from './WaveVisualizer.js';
import { CircularVisualizer } from './CircularVisualizer.js';
import { ParticleVisualizer } from './ParticleVisualizer.js';
import { ThreeVisualizer } from './ThreeVisualizer.js';

export const VISUALIZER_MODES = [
  { id: 'spectrum', label: 'Spectrum', hint: 'FFT bars' },
  { id: 'waveform', label: 'Waveform', hint: 'WaveSurfer' },
  { id: 'circular', label: 'Circular', hint: 'Radial FFT' },
  { id: 'particle', label: 'Particles', hint: 'Bass field' },
  { id: 'milkdrop', label: 'MilkDrop', hint: 'Butterchurn' },
  { id: 'three', label: '3D object', hint: 'Three.js' }
];

const FALLBACK_PRESETS = ['Neon Spiral', 'Kaleidoscope', 'Feedback Bloom', 'Deep Current', 'Solar Wind'];

/** Owns the render loop, mode switching and optional vendor visualizers. */
export class VisualizerManager {
  constructor(options) {
    this.canvas = options.canvas;
    this.wrapper = options.wrapper;
    this.wavesurferHost = options.wavesurferHost;
    this.threeHost = options.threeHost;
    this.analyzer = options.analyzer;
    this.player = options.player;
    this.albumArt = options.albumArt;
    this.palette = options.palette;
    this.vendors = options.vendors || {};
    this.onMeter = options.onMeter || (() => {});
    this.ctx = this.canvas.getContext('2d');
    this.mode = VISUALIZER_MODES.some((item) => item.id === options.mode) ? options.mode : 'spectrum';
    this.track = null;
    this.butter = null;
    this.butterCanvas = null;
    this.presetNames = [...FALLBACK_PRESETS];
    this.presetName = FALLBACK_PRESETS[0];
    this.presetMap = {};
    this.dpr = 1;
    this.width = 1;
    this.height = 1;
    this._frame = null;
    this._lastTime = performance.now();
    this._tick = 0;
  }

  async init() {
    this.spectrum = new SpectrumVisualizer(this.canvas, this.palette);
    this.wave = new WaveVisualizer(this.canvas, this.wavesurferHost, this.analyzer, this.palette, {
      onSeek: (relative) => this.player.seekRatio(relative)
    });
    await this.wave.init(this.vendors.wavesurfer);
    this.circular = new CircularVisualizer(this.canvas, this.palette, this.albumArt);
    this.particle = new ParticleVisualizer(this.canvas, this.palette);
    this.three = new ThreeVisualizer(this.threeHost, this.canvas, this.palette, this.vendors.three, {
      gsap: this.vendors.gsap
    });
    await this.three.init();

    this._initButterchurn();
    this._observeResize();
    this.resize();
    this.setMode(this.mode);
    this.start();
    return this;
  }

  _initButterchurn() {
    const butterchurn = this.vendors.butterchurn;
    if (!butterchurn?.createVisualizer) return;
    try {
      // Butterchurn's GL viewport is sized from the width/height passed to
      // `setRendererSize`, in device pixels, while the canvas buffer is
      // CSS size × DPR. Pass it that same buffer size and pin its own pixel
      // ratio to 1, or the viewport covers only 1/DPR of the canvas and
      // leaves a black band along the top and right edges on HiDPI screens.
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = Math.max(320, this.wrapper.clientWidth || 320);
      const cssHeight = Math.max(200, this.wrapper.clientHeight || 200);
      const bufferWidth = Math.floor(cssWidth * ratio);
      const bufferHeight = Math.floor(cssHeight * ratio);

      this.butterCanvas = document.createElement('canvas');
      this.butterCanvas.className = 'viz-butter-canvas';
      this.butterCanvas.width = bufferWidth;
      this.butterCanvas.height = bufferHeight;
      this.wrapper.append(this.butterCanvas);
      this.butter = butterchurn.createVisualizer(this.player.ctx, this.butterCanvas, {
        width: bufferWidth,
        height: bufferHeight,
        pixelRatio: 1,
        meshWidth: 32,
        meshHeight: 24
      });
      this.butter.connectAudio(this.player.getAudioNode());
      // Size the canvas up front; `resize()` re-syncs it later.
      try {
        this.butter.setRendererSize?.(bufferWidth, bufferHeight, { pixelRatio: 1, textureRatio: 1 });
      } catch { /* older build */ }
      const presets = this.vendors.butterchurnPresets?.getPresets?.()
        || this.vendors.butterchurnPresets?.presets
        || {};
      this.presetMap = presets;
      const names = Object.keys(presets).sort();
      if (names.length) this.presetNames = names.slice(0, 60);
      this.setPreset(this.presetNames[0]);
    } catch (error) {
      console.warn('[butterchurn] falling back to canvas MilkDrop', error);
      this.butter = null;
      this.butterCanvas?.remove();
      this.butterCanvas = null;
    }
  }

  _observeResize() {
    if (window.ResizeObserver) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.wrapper);
    } else {
      window.addEventListener('resize', () => this.resize());
    }
  }

  _applyCanvasTransform() {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  resize() {
    const rect = this.wrapper.getBoundingClientRect();
    // Hidden views report 0x0; keep the last good size instead of collapsing
    // the canvas to 1x1 and drawing at the wrong scale when the view returns.
    if (rect.width < 2 || rect.height < 2) return;
    this.width = Math.floor(rect.width);
    this.height = Math.floor(rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this._applyCanvasTransform();

    this.spectrum.resize(this.width, this.height);
    this.wave.resize(this.width, this.height);
    this.circular.resize(this.width, this.height);
    this.particle.resize(this.width, this.height);
    this.three.resize(this.width, this.height);

    if (this.butterCanvas) {
      const bufferWidth = Math.floor(this.width * this.dpr);
      const bufferHeight = Math.floor(this.height * this.dpr);
      this.butterCanvas.width = bufferWidth;
      this.butterCanvas.height = bufferHeight;
      // Match the viewport to the canvas backing store, not the CSS size:
      // `setRendererSize` sizes the GL viewport in device pixels, so its
      // internal pixel ratio must stay at 1 (see `_initButterchurn`).
      try {
        this.butter?.setRendererSize?.(bufferWidth, bufferHeight, { pixelRatio: 1, textureRatio: 1 });
      } catch {
        try { this.butter?.setSize?.(bufferWidth, bufferHeight); } catch { /* no-op */ }
      }
    }
  }

  start() {
    if (this._frame) return;
    const loop = (time) => {
      const delta = Math.min(64, time - this._lastTime);
      this._lastTime = time;
      const data = this.analyzer.update().snapshot();
      this._draw(data, time, delta);
      this._tick += 1;
      if (this._tick % 5 === 0) this.onMeter(data);
      this._frame = requestAnimationFrame(loop);
    };
    this._frame = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this._frame);
    this._frame = null;
  }

  _draw(data, time, delta) {
    if (this.mode === 'milkdrop') {
      this.ctx.clearRect(0, 0, this.width, this.height);
      if (this.butter) {
        try {
          // Butterchurn 2.x renders with `render()`, not `renderFrame()`.
          this.butter.render();
          return;
        } catch (error) {
          console.warn('[butterchurn] render failed; using canvas fallback', error);
          this._disableButter();
        }
      }
      this._fallbackMilkdrop(data, time);
      return;
    }

    this.ctx.clearRect(0, 0, this.width, this.height);
    if (this.mode === 'spectrum') this.spectrum.draw(data, time);
    else if (this.mode === 'waveform') this.wave.draw(data, time);
    else if (this.mode === 'circular') this.circular.draw(data, time);
    else if (this.mode === 'particle') this.particle.draw(data, time, delta);
    else if (this.mode === 'three') this.three.draw(data, time, delta);
  }

  /** Stop using Butterchurn for the rest of the session; draw canvas fallback. */
  _disableButter() {
    this.butter = null;
    if (this.butterCanvas) {
      this.butterCanvas.classList.remove('is-visible');
    }
  }

  _fallbackMilkdrop(data, time) {
    const { ctx, width, height } = this;
    const { accent, focus, text } = this.palette;
    const cx = width / 2;
    const cy = height / 2;
    const seed = [...(this.presetName || 'MilkDrop')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const rings = 7;
    const spokes = 96;
    const maxRadius = Math.min(width, height) * 0.48;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    ctx.rotate(time * 0.00008 * (seed % 3 + 1));
    for (let ring = 1; ring <= rings; ring += 1) {
      const baseRadius = (ring / rings) * maxRadius;
      for (let i = 0; i < spokes; i += 1) {
        const bin = Math.floor((i / spokes) * data.freq.length * 0.55);
        const value = (data.freq[bin] || 0) / 255;
        const angle = (i / spokes) * Math.PI * 2 + ring * 0.18;
        const length = 6 + value * 42 * (1 - ring / (rings + 2));
        ctx.strokeStyle = ring % 2 ? accent : focus;
        ctx.globalAlpha = 0.1 + value * 0.55;
        ctx.lineWidth = Math.max(1, 3 - ring * 0.25);
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * baseRadius, Math.sin(angle) * baseRadius);
        ctx.lineTo(Math.cos(angle) * (baseRadius + length), Math.sin(angle) * (baseRadius + length));
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = text;
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${this.presetName} · canvas fallback`, 0, maxRadius + 22);
    ctx.restore();
  }

  setMode(mode) {
    if (!VISUALIZER_MODES.some((item) => item.id === mode)) return;
    this.active?.deactivate?.();
    this.wave?.deactivate?.();
    this.three?.deactivate?.();
    this.mode = mode;
    this.wrapper.dataset.mode = mode;
    const visualizer = {
      spectrum: this.spectrum,
      waveform: this.wave,
      circular: this.circular,
      particle: this.particle,
      three: this.three
    }[mode];
    this.active = visualizer || null;
    this.active?.activate?.();
    // A renderer may reset the shared 2D context; always restore DPR scaling.
    this._applyCanvasTransform();
    this.butterCanvas?.classList.toggle('is-visible', mode === 'milkdrop' && Boolean(this.butter));

    if (this.vendors.gsap && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.vendors.gsap.fromTo(
        this.wrapper,
        { opacity: 0.62, scale: 0.994 },
        { opacity: 1, scale: 1, duration: 0.42, ease: 'power2.out', overwrite: true, clearProps: 'opacity,scale' }
      );
    }
  }

  setTrack(track) {
    if (this.track?.id === track?.id) return;
    this.track = track;
    this.circular.setTrack(track);
    this.wave.loadTrack(track);
  }

  setTime(seconds, duration) {
    if (!duration) return;
    this.wave.setProgress(seconds / duration);
  }

  setPreset(name) {
    if (!name) return;
    this.presetName = name;
    const preset = this.presetMap?.[name];
    if (this.butter && preset) {
      try { this.butter.loadPreset(preset); }
      catch { /* preset may target a different Butterchurn version */ }
    }
  }

  getPresets() {
    return this.presetNames;
  }

  refreshPalette(palette) {
    this.palette = palette;
    this.spectrum.palette = palette;
    this.circular.palette = palette;
    this.particle.palette = palette;
    this.wave.refreshPalette(palette);
    this.three.refreshPalette(palette);
  }

  async toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.wrapper.requestFullscreen();
    } catch { /* fullscreen not permitted */ }
  }

  /** Butterchurn attaches to the player's input node; re-attach after EQ rewires. */
  reconnectAudio() {
    if (!this.butter) return;
    try { this.butter.connectAudio(this.player.getAudioNode()); }
    catch { /* visualizer will keep its last connection */ }
  }

  destroy() {
    this.stop();
    this._resizeObserver?.disconnect();
    this.wave.destroy();
    this.three.destroy();
    try { this.butter?.disconnectAudio?.(); } catch { /* no-op */ }
  }
}
