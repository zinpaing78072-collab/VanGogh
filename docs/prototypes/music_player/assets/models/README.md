# Models

The 3D visualizer creates its geometry procedurally in
`src/3d/ModelLoader.js`, so this folder is intentionally empty of binaries.
Four built-in shapes are available: `knot`, `orb`, `shards` and `particles`.

`ModelLoader.loadGLTF(url)` can load a `.glb`/`.gltf` file from this folder if
you want to try your own model, for example:

```js
const model = await window.VG_MUSIC.visualizer.three.loader.loadGLTF(
  './assets/models/my-object.glb'
);
window.VG_MUSIC.visualizer.three.scene.scene.add(model);
```

Keep large binaries out of the repository prototype unless they are needed for
review.
