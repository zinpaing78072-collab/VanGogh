/** Minimal Three.js scene shared by the 3D visualizer. */
export class SceneManager {
  constructor(host, THREE, palette = {}) {
    this.host = host;
    this.THREE = THREE;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
    this.camera.position.set(0, 0, 8.6);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.className = 'viz-three-canvas';
    host.append(this.renderer.domElement);

    this.ambient = new THREE.AmbientLight(0xffffff, 0.65);
    this.key = new THREE.PointLight(0xff2e97, 26, 32);
    this.key.position.set(5, 4, 7);
    this.fill = new THREE.PointLight(0x00f0ff, 18, 32);
    this.fill.position.set(-6, -3, 5);
    this.scene.add(this.ambient, this.key, this.fill);

    this.grid = new THREE.GridHelper(20, 20, 0x00f0ff, 0x333344);
    this.grid.position.y = -3.4;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.18;
    this.scene.add(this.grid);

    this.setPalette(palette);
    this.resize(host.clientWidth || 800, host.clientHeight || 500);
  }

  setPalette(palette = {}) {
    const toColor = (value, fallback) => {
      try { return new this.THREE.Color(value || fallback); }
      catch { return new this.THREE.Color(fallback); }
    };
    this.key.color.copy(toColor(palette.accent, '#ff2e97'));
    this.fill.color.copy(toColor(palette.focus, '#00f0ff'));
    this.grid.material.color.copy(toColor(palette.focus, '#00f0ff'));
  }

  resize(width, height) {
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
