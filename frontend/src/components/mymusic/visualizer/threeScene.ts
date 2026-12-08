import type {
  AmbientLight,
  Color,
  GridHelper,
  Group,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  WebGLRenderer,
} from "three";
import type { AudioFrame } from "./analyzer";
import type { Palette } from "./modes";

type ThreeModule = typeof import("three");

/** A small Three.js scene: a torus knot, a wireframe shell and a floor grid,
 * all driven by the analyser. Created only when the 3D mode is first opened. */
export class ThreeScene {
  private readonly three: ThreeModule;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly renderer: WebGLRenderer;
  private readonly group: Group;
  private readonly grid: GridHelper;
  private readonly keyLight: PointLight;
  private readonly fillLight: PointLight;
  private readonly ambient: AmbientLight;
  private readonly knot: Mesh;
  private readonly wire: Mesh;
  private readonly knotMaterial: MeshStandardMaterial;
  private readonly wireMaterial: MeshBasicMaterial;
  private readonly onPointerDown: (event: PointerEvent) => void;
  private readonly onPointerMove: (event: PointerEvent) => void;
  private readonly onPointerUp: (event: PointerEvent) => void;
  private velocity = { x: 0, y: 0 };
  private dragging = false;
  private last = { x: 0, y: 0 };

  constructor(three: ThreeModule, host: HTMLElement, palette: Palette) {
    this.three = three;
    this.scene = new three.Scene();
    this.camera = new three.PerspectiveCamera(48, 1, 0.1, 100);
    this.camera.position.set(0, 0, 8.6);

    this.renderer = new three.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.className = "viz-three-canvas";
    host.appendChild(this.renderer.domElement);

    this.ambient = new three.AmbientLight(0xffffff, 0.65);
    this.keyLight = new three.PointLight(0xff2e97, 26, 32);
    this.keyLight.position.set(5, 4, 7);
    this.fillLight = new three.PointLight(0x00f0ff, 18, 32);
    this.fillLight.position.set(-6, -3, 5);
    this.scene.add(this.ambient, this.keyLight, this.fillLight);

    this.grid = new three.GridHelper(20, 20, 0x00f0ff, 0x333344);
    this.grid.position.y = -3.4;
    const gridMaterial = this.grid.material as LineBasicMaterial;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.18;
    this.scene.add(this.grid);

    this.group = new three.Group();
    this.knotMaterial = new three.MeshStandardMaterial({
      color: palette.accent,
      emissive: palette.accent,
      emissiveIntensity: 0.35,
      metalness: 0.68,
      roughness: 0.22,
    });
    this.knot = new three.Mesh(
      new three.TorusKnotGeometry(1.85, 0.55, 200, 24, 2, 3),
      this.knotMaterial
    );
    this.wireMaterial = new three.MeshBasicMaterial({
      color: palette.focus,
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    });
    this.wire = new three.Mesh(new three.IcosahedronGeometry(3.15, 1), this.wireMaterial);
    this.group.add(this.knot, this.wire);
    this.scene.add(this.group);
    this.setPalette(palette);

    const element = this.renderer.domElement;
    this.onPointerDown = (event) => {
      this.dragging = true;
      this.last = { x: event.clientX, y: event.clientY };
      element.setPointerCapture?.(event.pointerId);
    };
    this.onPointerMove = (event) => {
      if (!this.dragging) return;
      this.velocity.y += (event.clientX - this.last.x) * 0.004;
      this.velocity.x += (event.clientY - this.last.y) * 0.004;
      this.last = { x: event.clientX, y: event.clientY };
    };
    this.onPointerUp = (event) => {
      this.dragging = false;
      element.releasePointerCapture?.(event.pointerId);
    };
    element.addEventListener("pointerdown", this.onPointerDown);
    element.addEventListener("pointermove", this.onPointerMove);
    element.addEventListener("pointerup", this.onPointerUp);
    element.addEventListener("pointercancel", this.onPointerUp);
  }

  setPalette(palette: Palette): void {
    const color = (value: string, fallback: string): Color => {
      try {
        return new this.three.Color(value || fallback);
      } catch {
        return new this.three.Color(fallback);
      }
    };
    this.keyLight.color.copy(color(palette.accent, "#ff2e97"));
    this.fillLight.color.copy(color(palette.focus, "#00f0ff"));
    (this.grid.material as LineBasicMaterial).color.copy(color(palette.focus, "#00f0ff"));
    this.knotMaterial.color.copy(color(palette.accent, "#ff2e97"));
    this.knotMaterial.emissive.copy(color(palette.accent, "#ff2e97"));
    this.wireMaterial.color.copy(color(palette.focus, "#00f0ff"));
  }

  resize(width: number, height: number): void {
    if (width < 2 || height < 2) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  update(frame: AudioFrame, delta: number): void {
    const scale = Math.min(2, Math.max(0.25, delta / 16));
    this.velocity.x *= 0.94;
    this.velocity.y *= 0.94;
    this.group.rotation.x += (0.0016 + frame.mid * 0.012 + this.velocity.x) * scale;
    this.group.rotation.y += (0.003 + frame.treble * 0.018 + this.velocity.y) * scale;
    const target = 1 + frame.bass * 0.32 + frame.energy * 0.08;
    const current = this.group.scale.x;
    const next = current + (target - current) * 0.14 * scale;
    this.group.scale.setScalar(next);
    this.camera.position.z += (8.6 - frame.energy * 1.1 - this.camera.position.z) * 0.08;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    const element = this.renderer.domElement;
    element.removeEventListener("pointerdown", this.onPointerDown);
    element.removeEventListener("pointermove", this.onPointerMove);
    element.removeEventListener("pointerup", this.onPointerUp);
    element.removeEventListener("pointercancel", this.onPointerUp);
    this.knot.geometry.dispose();
    this.knotMaterial.dispose();
    this.wire.geometry.dispose();
    this.wireMaterial.dispose();
    this.grid.geometry.dispose();
    (this.grid.material as LineBasicMaterial).dispose();
    this.renderer.dispose();
    element.remove();
  }
}
