/** Pointer drag + audio-driven rotation/scale for the active model. */
export class ModelController {
  constructor(model, target, THREE) {
    this.THREE = THREE;
    this.target = target;
    this.setModel(model);
    this.dragging = false;
    this.last = { x: 0, y: 0 };
    this.velocity = { x: 0, y: 0 };

    this._down = (event) => {
      this.dragging = true;
      this.last = { x: event.clientX, y: event.clientY };
      target.setPointerCapture?.(event.pointerId);
    };
    this._move = (event) => {
      if (!this.dragging) return;
      this.velocity.y += (event.clientX - this.last.x) * 0.004;
      this.velocity.x += (event.clientY - this.last.y) * 0.004;
      this.last = { x: event.clientX, y: event.clientY };
    };
    this._up = (event) => {
      this.dragging = false;
      target.releasePointerCapture?.(event.pointerId);
    };
    target.addEventListener('pointerdown', this._down);
    target.addEventListener('pointermove', this._move);
    target.addEventListener('pointerup', this._up);
    target.addEventListener('pointercancel', this._up);
  }

  setModel(model) {
    this.model = model;
  }

  update(data, time, delta = 16) {
    if (!this.model) return;
    const scale = delta / 16;
    this.velocity.x *= 0.94;
    this.velocity.y *= 0.94;
    this.model.rotation.x += (0.0016 + data.mid * 0.012 + this.velocity.x) * scale;
    this.model.rotation.y += (0.003 + data.treble * 0.018 + this.velocity.y) * scale;
    const target = 1 + data.bass * 0.32 + data.energy * 0.08;
    const current = this.model.scale.x;
    const next = current + (target - current) * 0.14 * scale;
    this.model.scale.setScalar(next);
  }

  dispose() {
    this.target.removeEventListener('pointerdown', this._down);
    this.target.removeEventListener('pointermove', this._move);
    this.target.removeEventListener('pointerup', this._up);
    this.target.removeEventListener('pointercancel', this._up);
  }
}
