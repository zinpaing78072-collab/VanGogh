import { ensureAnalyser } from "../audioGraph";
import { EMPTY_COVER, coverSrc } from "../covers";
import { AudioAnalyzer, type AudioFrame } from "./analyzer";
import {
  ParticleField,
  drawCircular,
  drawMilkdropFallback,
  drawSpectrum,
  drawWaveform,
  drawWireframe,
  type Palette,
} from "./modes";
import { ThreeScene } from "./threeScene";
import type { Track } from "../../../lib/music";
import type { ButterchurnVisualizer } from "butterchurn";

/**
 * The stage's render loop and vendor lifecycle.
 *
 * Plain canvas modes cost nothing until the view opens. Butterchurn,
 * WaveSurfer and Three are dynamic imports so they land in their own chunks
 * and only download when their tab is selected. The raw canvas fallbacks keep
 * every mode usable when a vendor cannot start (no WebGL, a failed decode, a
 * preset that targets another Butterchurn build).
 */

export type VizMode = "spectrum" | "circular" | "waveform" | "particle" | "milkdrop" | "three";

export interface VizModeOption {
  id: VizMode;
  label: string;
  hint: string;
}

export const VIZ_MODES: readonly VizModeOption[] = [
  { id: "spectrum", label: "Spectrum", hint: "FFT bars" },
  { id: "circular", label: "Circular", hint: "Radial FFT" },
  { id: "waveform", label: "Waveform", hint: "WaveSurfer" },
  { id: "particle", label: "Particles", hint: "Bass field" },
  { id: "milkdrop", label: "MilkDrop", hint: "Butterchurn" },
  { id: "three", label: "3D object", hint: "Three.js" },
];

/** Read the active skin's role tokens. A theme can repaint the stage without
 * knowing it exists. */
export function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    accent: read("--accent", "#D8A931"),
    focus: read("--focus", "#7FA6C9"),
    text: read("--text", "#ffffff"),
  };
}

export interface VisualizerOptions {
  canvas: HTMLCanvasElement;
  wrapper: HTMLElement;
  waveHost: HTMLElement;
  threeHost: HTMLElement;
  palette?: Palette;
  /** 0–1 playback position, polled so the stage does not re-render per tick. */
  getProgress?: () => number;
  /** A WaveSurfer click on the waveform. */
  onSeek?: (ratio: number) => void;
  /** Every fifth frame: the HUD updates from here without React state. */
  onFrame?: (frame: AudioFrame, mode: VizMode) => void;
  /** A short human-readable line for the stage footer. */
  onStatus?: (status: string) => void;
}

interface WaveSurferLike {
  load(url: string): Promise<void>;
  destroy(): void;
  setTime(seconds: number): void;
  getDuration(): number;
  isPlaying?(): boolean;
  setOptions(options: Record<string, unknown>): void;
  on(event: string, handler: (...args: unknown[]) => void): () => void;
}

interface WaveSurferFactory {
  create(options: Record<string, unknown>): WaveSurferLike;
}

type ThreeModule = typeof import("three");

/** Butterchurn and its preset pack are webpack UMD bundles whose entry exports
 * `{ default: Class }`; the bundler's CJS interop can wrap that again. Unwrap
 * default layers until the class itself lands. */
function unwrapDefault<T>(module: unknown): T | null {
  let current = module;
  for (let depth = 0; depth < 3; depth += 1) {
    if (!current || typeof current !== "object") return (current as T) ?? null;
    const record = current as { default?: unknown };
    if (!("default" in record) || record.default === undefined || record.default === current) {
      return record as T;
    }
    current = record.default;
  }
  return (current as T) ?? null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function seedEnvelope(length: number): Float32Array {
  const envelope = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const shape = 0.35 + 0.65 * Math.abs(Math.sin(index * 0.07));
    envelope[index] = shape * (0.4 + Math.random() * 0.6);
  }
  return envelope;
}

export class Visualizer {
  private readonly canvas: HTMLCanvasElement;
  private readonly wrapper: HTMLElement;
  private readonly waveHost: HTMLElement;
  private readonly threeHost: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly analyzer = new AudioAnalyzer();
  private readonly particles = new ParticleField();
  private readonly options: VisualizerOptions;
  private readonly onWindowResize: () => void;
  private resizeObserver: ResizeObserver | null = null;

  private palette: Palette;
  private envelope = seedEnvelope(128);
  private width = 1;
  private height = 1;
  private dpr = 1;
  private mode: VizMode = "spectrum";
  private track: Track | null = null;
  private cover: HTMLImageElement | null = null;
  private frame: number | null = null;
  private lastTime = performance.now();
  private tick = 0;
  private destroyed = false;

  private butter: ButterchurnVisualizer | null = null;
  private butterCanvas: HTMLCanvasElement | null = null;
  private butterPromise: Promise<void> | null = null;
  private butterBroken = false;
  private presetMap: Record<string, object> = {};
  private presetNames: string[] = [];
  private presetName = "";

  private waveSurfer: WaveSurferLike | null = null;
  private wavePromise: Promise<void> | null = null;
  private waveBroken = false;
  private waveReady = false;
  private waveTrackId = "";

  private three: ThreeScene | null = null;
  private threePromise: Promise<void> | null = null;
  private threeBroken = false;

  constructor(options: VisualizerOptions) {
    this.options = options;
    this.canvas = options.canvas;
    this.wrapper = options.wrapper;
    this.waveHost = options.waveHost;
    this.threeHost = options.threeHost;
    this.palette = options.palette ?? readPalette();
    const context = this.canvas.getContext("2d");
    if (!context) throw new Error("The visualizer needs a 2D canvas context.");
    this.ctx = context;
    this.particles.configure(this.width, this.height, this.palette);

    this.resize();
    this.onWindowResize = () => this.resize();
    window.addEventListener("resize", this.onWindowResize);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.wrapper);
    }

    this.options.onStatus?.("Web Audio ready");
    this.start();
  }

  // ------------------------------------------------------------ mode + chrome

  setActive(active: boolean): void {
    if (active) this.start();
    else this.stop();
  }

  setMode(mode: VizMode): void {
    if (!VIZ_MODES.some((item) => item.id === mode)) return;
    this.mode = mode;
    this.wrapper.dataset.mode = mode;
    if (mode === "milkdrop") void this.ensureButterchurn();
    if (mode === "waveform") void this.ensureWaveSurfer();
    if (mode === "three") void this.ensureThree();
    this.applyVisibility();
  }

  getMode(): VizMode {
    return this.mode;
  }

  setPreset(name: string): void {
    if (!name) return;
    this.presetName = name;
    const preset = this.presetMap[name];
    if (!this.butter || !preset) return;
    try {
      this.butter.loadPreset(preset);
    } catch {
      this.options.onStatus?.("Preset could not load; keeping the previous one");
    }
  }

  setPalette(palette: Palette): void {
    this.palette = palette;
    this.particles.configure(this.width, this.height, palette);
    this.three?.setPalette(palette);
    if (this.waveSurfer) {
      try {
        this.waveSurfer.setOptions({
          waveColor: palette.focus,
          progressColor: palette.accent,
          cursorColor: palette.text,
        });
      } catch {
        // Older WaveSurfer builds may not accept a live palette change.
      }
    }
  }

  setTrack(track: Track | null): void {
    if (this.track?.id === track?.id) return;
    this.track = track;
    this.cover = null;
    const id = track?.id ?? "";
    const source = track ? track.cover || coverSrc(track.album) : EMPTY_COVER;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (this.track?.id === id) this.cover = image;
    };
    image.onerror = () => {
      if (this.track?.id === id) this.cover = null;
    };
    image.src = source;
    this.loadWaveTrack();
  }

  async ensureButterchurn(): Promise<void> {
    if (this.butter || this.butterBroken) return;
    if (!this.butterPromise) {
      this.butterPromise = (async () => {
        try {
          const imported = await import("butterchurn");
          const factory = unwrapDefault<{
            createVisualizer?: (
              context: AudioContext,
              canvas: HTMLCanvasElement,
              options: { width: number; height: number }
            ) => ButterchurnVisualizer;
          }>(imported);
          if (!factory || typeof factory.createVisualizer !== "function") {
            throw new Error("Butterchurn did not expose createVisualizer.");
          }
          const analyser = ensureAnalyser();
          if (!analyser) throw new Error("Web Audio is unavailable.");
          if (this.destroyed) return;

          // Butterchurn sizes its GL viewport from the device-pixel buffer, so
          // pass the backing-store size and pin its internal ratio to 1.
          const ratio = Math.min(window.devicePixelRatio || 1, 2);
          const rect = this.wrapper.getBoundingClientRect();
          const cssWidth = Math.max(320, Math.floor(rect.width) || 320);
          const cssHeight = Math.max(200, Math.floor(rect.height) || 200);
          const bufferWidth = Math.max(2, Math.floor(cssWidth * ratio));
          const bufferHeight = Math.max(2, Math.floor(cssHeight * ratio));

          const canvas = document.createElement("canvas");
          canvas.className = "viz-butter-canvas";
          canvas.width = bufferWidth;
          canvas.height = bufferHeight;
          this.wrapper.append(canvas);

          const visualizer = factory.createVisualizer(
            analyser.context as AudioContext,
            canvas,
            { width: bufferWidth, height: bufferHeight }
          );
          visualizer.connectAudio(analyser);
          try {
            visualizer.setRendererSize?.(bufferWidth, bufferHeight, {
              pixelRatio: 1,
              textureRatio: 1,
            });
          } catch {
            visualizer.setSize?.(bufferWidth, bufferHeight);
          }

          const presetsModule = await import(
            "butterchurn-presets/lib/butterchurnPresetsMinimal.min.js"
          );
          const presetsFactory = unwrapDefault<{
            getPresets?: () => Record<string, object>;
          }>(presetsModule);
          const presets = presetsFactory?.getPresets ? presetsFactory.getPresets() : {};
          this.presetMap = presets && typeof presets === "object" ? presets : {};
          this.presetNames = Object.keys(this.presetMap).sort();
          this.butter = visualizer;
          this.butterCanvas = canvas;
          const preferred =
            this.presetName && this.presetMap[this.presetName]
              ? this.presetName
              : this.presetNames[0];
          if (preferred) this.setPreset(preferred);
          this.options.onStatus?.("Butterchurn ready");
          this.applyVisibility();
        } catch (error) {
          console.warn("[visualizer] Butterchurn unavailable; using canvas MilkDrop", error);
          this.butter = null;
          this.butterCanvas?.remove();
          this.butterCanvas = null;
          this.butterBroken = true;
          this.options.onStatus?.("MilkDrop canvas fallback");
          this.applyVisibility();
        }
      })();
    }
    await this.butterPromise;
  }

  async ensureWaveSurfer(): Promise<void> {
    if (this.waveSurfer || this.waveBroken) {
      this.loadWaveTrack();
      return;
    }
    if (!this.wavePromise) {
      this.wavePromise = (async () => {
        try {
          const imported = await import("wavesurfer.js");
          const candidate = imported as unknown as {
            default?: WaveSurferFactory;
            create?: WaveSurferFactory["create"];
          };
          const factory = candidate.default ?? (candidate as WaveSurferFactory);
          if (typeof factory.create !== "function") {
            throw new Error("WaveSurfer did not expose create.");
          }
          if (this.destroyed) return;
          const instance = factory.create({
            container: this.waveHost,
            height: 92,
            waveColor: this.palette.focus,
            progressColor: this.palette.accent,
            cursorColor: this.palette.text,
            cursorWidth: 1,
            barWidth: 2,
            barGap: 2,
            barRadius: 2,
            normalize: true,
            interact: true,
            hideScrollbar: true,
          });
          instance.on("ready", () => {
            this.waveReady = true;
            this.applyVisibility();
          });
          instance.on("error", () => {
            this.waveReady = false;
            this.applyVisibility();
          });
          instance.on("interaction", (relative: unknown) => {
            const ratio = Number(relative);
            if (Number.isFinite(ratio)) this.options.onSeek?.(clamp(ratio, 0, 1));
          });
          this.waveSurfer = instance;
          this.loadWaveTrack();
        } catch (error) {
          console.warn("[visualizer] WaveSurfer unavailable; using canvas waveform", error);
          this.waveSurfer = null;
          this.waveBroken = true;
          this.waveReady = false;
          this.options.onStatus?.("Canvas waveform fallback");
          this.applyVisibility();
        }
      })();
    }
    await this.wavePromise;
  }

  async ensureThree(): Promise<void> {
    if (this.three || this.threeBroken) return;
    if (!this.threePromise) {
      this.threePromise = (async () => {
        try {
          const three = (await import("three")) as ThreeModule;
          if (this.destroyed) return;
          this.three = new ThreeScene(three, this.threeHost, this.palette);
          this.three.resize(this.width, this.height);
          this.applyVisibility();
        } catch (error) {
          console.warn("[visualizer] Three.js unavailable; using wireframe canvas", error);
          this.three = null;
          this.threeBroken = true;
          this.options.onStatus?.("3D wireframe fallback");
          this.applyVisibility();
        }
      })();
    }
    await this.threePromise;
  }

  // ------------------------------------------------------------------ geometry

  resize(): void {
    const rect = this.wrapper.getBoundingClientRect();
    // A hidden view reports 0x0; keep the last good size instead of collapsing.
    if (rect.width < 2 || rect.height < 2) return;
    this.width = Math.floor(rect.width);
    this.height = Math.floor(rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(2, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(2, Math.floor(this.height * this.dpr));
    this.canvas.style.width = this.width + "px";
    this.canvas.style.height = this.height + "px";
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.particles.configure(this.width, this.height, this.palette);
    this.three?.resize(this.width, this.height);

    if (this.butterCanvas) {
      const bufferWidth = Math.max(2, Math.floor(this.width * this.dpr));
      const bufferHeight = Math.max(2, Math.floor(this.height * this.dpr));
      this.butterCanvas.width = bufferWidth;
      this.butterCanvas.height = bufferHeight;
      try {
        this.butter?.setRendererSize?.(bufferWidth, bufferHeight, {
          pixelRatio: 1,
          textureRatio: 1,
        });
      } catch {
        try {
          this.butter?.setSize?.(bufferWidth, bufferHeight);
        } catch {
          // Older Butterchurn build.
        }
      }
    }
  }

  // --------------------------------------------------------------------- loop

  private start(): void {
    if (this.frame !== null || this.destroyed) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.loop);
  }

  private stop(): void {
    if (this.frame === null) return;
    cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private loop = (time: number): void => {
    if (this.destroyed) return;
    const delta = Math.min(64, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    const data = this.analyzer.update();
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.draw(data, time, delta);

    this.tick += 1;
    if (this.tick % 5 === 0) {
      this.syncWaveProgress();
      this.options.onFrame?.(data, this.mode);
    }
    this.frame = requestAnimationFrame(this.loop);
  };

  private draw(data: AudioFrame, time: number, delta: number): void {
    const view = {
      ctx: this.ctx,
      width: this.width,
      height: this.height,
      palette: this.palette,
    };

    switch (this.mode) {
      case "spectrum":
        drawSpectrum(view, data);
        break;
      case "circular":
        drawCircular(view, data, this.cover);
        break;
      case "waveform":
        drawWaveform(view, data, this.envelope, this.waveReady);
        break;
      case "particle":
        this.particles.draw(view, data, delta);
        break;
      case "milkdrop":
        if (this.butter) {
          try {
            this.butter.render();
          } catch (error) {
            console.warn("[visualizer] Butterchurn render failed; using canvas fallback", error);
            this.disableButter();
            drawMilkdropFallback(view, data, time, this.presetName || "MilkDrop");
          }
        } else {
          drawMilkdropFallback(view, data, time, this.presetName || "MilkDrop");
        }
        break;
      case "three":
        if (this.three) {
          this.three.update(data, delta);
          this.three.render();
        } else {
          drawWireframe(view, data, time);
        }
        break;
    }
  }

  private disableButter(): void {
    if (this.butter) {
      try {
        const analyser = ensureAnalyser();
        this.butter.disconnectAudio?.(analyser ?? undefined);
      } catch {
        // It may already be detached.
      }
    }
    this.butter = null;
    this.butterBroken = true;
    this.butterCanvas?.classList.remove("is-visible");
    this.options.onStatus?.("MilkDrop canvas fallback");
    this.applyVisibility();
  }

  private applyVisibility(): void {
    const waveVisible = this.mode === "waveform" && this.waveReady;
    this.waveHost.classList.toggle("is-visible", waveVisible);
    const butterVisible = this.mode === "milkdrop" && Boolean(this.butter);
    this.butterCanvas?.classList.toggle("is-visible", butterVisible);
    const threeVisible = this.mode === "three" && Boolean(this.three);
    this.threeHost.classList.toggle("is-visible", threeVisible);
  }

  private loadWaveTrack(): void {
    this.waveReady = false;
    this.applyVisibility();
    const instance = this.waveSurfer;
    const track = this.track;
    if (!instance || !track || track.demo || !track.src) return;
    if (this.waveTrackId === track.id) return;
    const id = track.id;
    this.waveTrackId = id;
    void instance.load(track.src).catch(() => {
      if (this.track?.id === id) {
        this.waveReady = false;
        this.applyVisibility();
      }
    });
  }

  private syncWaveProgress(): void {
    const instance = this.waveSurfer;
    if (!instance || !this.waveReady) return;
    if (instance.isPlaying?.()) return;
    const duration = instance.getDuration();
    if (!(duration > 0)) return;
    const ratio = clamp(this.options.getProgress?.() ?? 0, 0, 1);
    try {
      instance.setTime(ratio * duration);
    } catch {
      // WaveSurfer is still decoding.
    }
  }

  // ------------------------------------------------------------------ teardown

  destroy(): void {
    this.destroyed = true;
    this.stop();
    window.removeEventListener("resize", this.onWindowResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    try {
      this.waveSurfer?.destroy();
    } catch {
      // The instance may already be gone.
    }
    this.waveSurfer = null;
    this.three?.dispose();
    this.three = null;
    if (this.butter) {
      try {
        const analyser = ensureAnalyser();
        this.butter.disconnectAudio?.(analyser ?? undefined);
      } catch {
        // Already detached.
      }
    }
    this.butter = null;
    this.butterCanvas?.remove();
    this.butterCanvas = null;
    this.waveHost.replaceChildren();
    this.threeHost.replaceChildren();
  }
}
