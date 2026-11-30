import { SceneManager } from '../3d/SceneManager.js';
import { ModelLoader } from '../3d/ModelLoader.js';
import { ModelController } from '../3d/ModelController.js';
import { AnimationController } from '../3d/AnimationController.js';

/** Three.js audio-reactive object with a 2D wireframe fallback. */
export class ThreeVisualizer {
  constructor(host, fallbackCanvas, palette, THREE, options = {}) {
    this.host = host;
    this.canvas = fallbackCanvas;
    this.ctx = fallbackCanvas.getContext('2d');
    this.palette = palette;
    this.THREE = THREE;
    this.gsap = options.gsap || null;
    this.ready = false;
    this.modelType = 'knot';
  }

  async init() {
    if (!this.THREE) return false;
    try {
      this.scene = new SceneManager(this.host, this.THREE, this.palette);
      this.loader = new ModelLoader(this.THREE);
      this.model = this.loader.create(this.modelType, this.palette);
      this.scene.scene.add(this.model);
      this.controller = new ModelController(this.model, this.scene.renderer.domElement, this.THREE);
      this.animation = new AnimationController({ camera: this.scene.camera, model: this.model, gsap: this.gsap });
      this.ready = true;
      return true;
    } catch (error) {
      console.warn('[three] falling back to canvas wireframe', error);
      return false;
    }
  }

  setModel(type) {
    this.modelType = type;
    if (!this.ready) return;
    this.scene.scene.remove(this.model);
    this.model = this.loader.create(type, this.palette);
    this.scene.scene.add(this.model);
    this.controller.setModel(this.model);
    this.animation.setModel(this.model);
    this.animation.enter();
  }

  refreshPalette(palette) {
    this.palette = palette;
    if (!this.ready) return;
    this.scene.setPalette(palette);
    // Recolor in place: rebuilding the model on every theme switch restarts
    // the entrance tween and can leave the scene briefly blank.
    this.model.traverse((node) => {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach((material) => {
        if (!material) return;
        const useFocus = node.type === 'Points' || material.wireframe;
        const color = useFocus ? palette.focus : palette.accent;
        try { material.color?.set?.(color || (useFocus ? '#00f0ff' : '#ff2e97')); }
        catch { /* invalid theme token keeps the previous color */ }
        try { material.emissive?.set?.(color || (useFocus ? '#00f0ff' : '#ff2e97')); }
        catch { /* no emissive channel on this material */ }
      });
    });
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.scene?.resize(width, height);
  }

  activate() {
    this.host.classList.add('is-visible');
    this.animation?.enter();
  }

  deactivate() {
    this.host.classList.remove('is-visible');
  }

  draw(data, time, delta = 16) {
    if (this.ready) {
      this.controller.update(data, time, delta);
      this.animation.update(data);
      this.scene.render();
      return;
    }
    this._fallback(data, time);
  }

  _fallback(data, time) {
    const { ctx, width, height } = this;
    if (!ctx || !width) return;
    const { accent, focus } = this.palette;
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * (0.24 + data.bass * 0.08);
    const rot = time * 0.00025;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.strokeStyle = focus;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 1;
    for (let ring = -4; ring <= 4; ring += 1) {
      ctx.beginPath();
      ctx.ellipse(0, ring * radius * 0.16, radius * Math.cos(ring * 0.24), radius * 0.28, rot * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.rotate(rot * 1.7);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < 12; i += 1) {
      ctx.rotate((Math.PI * 2) / 12);
      ctx.beginPath();
      ctx.moveTo(radius * 0.3, 0);
      ctx.lineTo(radius * (1 + data.treble * 0.3), 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  destroy() {
    this.controller?.dispose();
    this.animation?.dispose();
    this.scene?.dispose();
    this.host.classList.remove('is-visible');
  }
}
