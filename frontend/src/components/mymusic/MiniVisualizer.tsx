import { useEffect, useRef } from "react";
import { useTheme } from "../../theme/theme";
import { AudioAnalyzer } from "./visualizer/analyzer";

/**
 * The floating player's miniature spectrum.
 *
 * The full stage in Now playing owns WaveSurfer, Butterchurn and Three, which
 * is far too much for an 84px square that travels between views. This loop
 * reads the same shared analyser with the plain-canvas path and paints one
 * row of bars, so the small window still moves with the music.
 */
export function MiniVisualizer({ playing }: { playing: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const analyzer = new AudioAnalyzer();
    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue("--accent").trim() || "#D8A931";
    const glow = style.getPropertyValue("--focus").trim() || "#7FA6C9";

    let frame = 0;
    let running = true;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    const draw = () => {
      if (!running) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width > 1 && height > 1) {
        ctx.clearRect(0, 0, width, height);
        const data = playing ? analyzer.update() : null;
        const bins = data?.freq ?? null;
        const count = 20;
        const gap = Math.max(1, (width / count) * 0.3);
        const barWidth = (width - gap * (count + 1)) / count;
        for (let index = 0; index < count; index += 1) {
          let level = 0;
          if (bins && bins.length > 0) {
            // Low bins carry the beat; a mild curve keeps the right side alive.
            const bin = Math.min(
              bins.length - 1,
              Math.floor(Math.pow(index / count, 1.35) * bins.length * 0.62)
            );
            level = (bins[bin] ?? 0) / 255;
          }
          const barHeight = Math.max(playing ? 1.5 : 1, level * (height - 6));
          const x = gap + index * (barWidth + gap);
          const y = height - barHeight - 2;
          ctx.globalAlpha = 0.55 + level * 0.45;
          ctx.fillStyle = index % 5 === 0 ? glow : accent;
          ctx.fillRect(x, y, barWidth, barHeight);
        }
        ctx.globalAlpha = 1;
      }
      frame = window.requestAnimationFrame(draw);
    };

    frame = window.requestAnimationFrame(draw);

    return () => {
      running = false;
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [playing, theme]);

  return <canvas className="mini-viz" ref={canvasRef} aria-hidden="true" />;
}
