/** GSAP entrance plus a tiny lerp fallback for camera/scale motion. */
export class AnimationController {
  constructor({ camera, model, gsap = null }) {
    this.camera = camera;
    this.model = model;
    this.gsap = gsap;
    this.baseZ = 8.6;
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
  }

  setModel(model) {
    this.model = model;
  }

  enter() {
    if (!this.gsap || this.reduced) return;
    this.gsap.fromTo(this.camera.position, { z: 12.4 }, { z: this.baseZ, duration: 0.85, ease: 'power3.out', overwrite: true });
    if (this.model) {
      this.gsap.fromTo(this.model.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1, y: 1, z: 1, duration: 0.9, ease: 'back.out(1.7)', overwrite: true });
    }
  }

  update(data) {
    if (this.gsap || this.reduced || !this.camera) return;
    const target = this.baseZ - data.energy * 1.1;
    this.camera.position.z += (target - this.camera.position.z) * 0.08;
  }

  dispose() {
    this.gsap?.killTweensOf?.(this.camera.position);
    if (this.model) this.gsap?.killTweensOf?.(this.model.scale);
  }
}
