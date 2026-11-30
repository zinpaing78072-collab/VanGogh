/** Procedural models; no binary assets required. GLTF is optional. */
export class ModelLoader {
  constructor(THREE) {
    this.THREE = THREE;
  }

  create(type = 'knot', palette = {}) {
    const THREE = this.THREE;
    const accent = palette.accent || '#ff2e97';
    const focus = palette.focus || '#00f0ff';
    const group = new THREE.Group();

    if (type === 'orb') {
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(2.3, 2),
        new THREE.MeshStandardMaterial({ color: focus, wireframe: true, emissive: focus, emissiveIntensity: 0.28, transparent: true, opacity: 0.85 })
      );
      group.add(mesh);
    } else if (type === 'shards') {
      const geometry = new THREE.BoxGeometry(0.34, 0.34, 0.9);
      const material = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.25 });
      for (let i = 0; i < 28; i += 1) {
        const mesh = new THREE.Mesh(geometry, material);
        const angle = (i / 28) * Math.PI * 2;
        mesh.position.set(Math.cos(angle) * 2.2, Math.sin(angle * 2) * 1.4, Math.sin(angle) * 2.2);
        mesh.rotation.set(angle, angle * 0.5, angle * 1.7);
        group.add(mesh);
      }
    } else if (type === 'particles') {
      const count = 1100;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        const phi = Math.acos(1 - 2 * (i + 0.5) / count);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const radius = 2.5 + Math.random() * 0.35;
        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.cos(phi);
        positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      group.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: focus, size: 0.045, transparent: true, opacity: 0.9 })));
    } else {
      const mesh = new THREE.Mesh(
        new THREE.TorusKnotGeometry(1.85, 0.55, 200, 24, 2, 3),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.35, metalness: 0.68, roughness: 0.22 })
      );
      group.add(mesh);
      const wire = new THREE.Mesh(
        new THREE.IcosahedronGeometry(3.15, 1),
        new THREE.MeshBasicMaterial({ color: focus, wireframe: true, transparent: true, opacity: 0.16 })
      );
      group.add(wire);
    }

    group.userData.type = type;
    return group;
  }

  async loadGLTF(url) {
    try {
      const module = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/loaders/GLTFLoader.js');
      const loader = new module.GLTFLoader();
      const gltf = await loader.loadAsync(url);
      return gltf.scene;
    } catch (error) {
      console.warn('[3d] GLTF load failed', error);
      return null;
    }
  }
}
