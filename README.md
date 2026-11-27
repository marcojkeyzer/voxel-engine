# Voxelscape

A browser-native volumetric voxel landscape engine. Terrain is ray-marched
against a hierarchical heightfield, so the view distance is limited by the
horizon rather than by polygon count. Everything else — grass, bushes, trees,
deer — is streamed as instanced geometry around the player and animated by a
shared wind field.

Built with WebGL2 and zero runtime dependencies. No build step.

## Run it

```bash
npm start
# open http://localhost:5173
```

The server is a small static file server with the COOP/COEP headers needed for
`SharedArrayBuffer` and high-resolution timers. It serves the repository root.

## Controls

| Input | Action |
| --- | --- |
| Mouse | Look (click canvas to lock pointer) |
| `W` `A` `S` `D` | Walk |
| `Shift` | Sprint |
| `Space` | Jump / swim up |
| `H` | Toggle fly mode |
| `F` | Fly up (while flying) |
| `R` | Respawn at the generated spawn point |
| `Tab` | Open/close the editor |
| `P` | Save a screenshot |
| `Esc` | Release pointer / close editor |

## What is in the box

### Terrain

- Seeded 2D Perlin noise with domain warping, continental masks, ridged
  multifractal mountains, river valleys and multi-scale detail.
- Generated in 2–4 web workers as row slices and transferred to the main thread.
- Uploaded as two `R16F` texture chains: an average chain for surface height and
  a max chain for empty-space skipping. Both have full mipmaps; the average
  chain uses anisotropic filtering.
- The fragment shader marches the heightfield with hierarchical max-mip skipping,
  footprint-based LOD, voxel quantization and a bisection refine. It writes
  `gl_FragDepth` in log space so the raymarched terrain and the rasterized
  foliage share one depth buffer.
- Water is shaded from the same heightfield with foam, specular and depth-based
  colour. Procedural biome albedo (grass, rock, sand, snow, forest floor) is
  computed per hit.

### Sky and atmosphere

- Analytic sky with sun disk, sunset band, Rayleigh-ish gradient, procedural
  cloud layer, cloud shadows and stars.
- HDR `RGBA16F` render target, bright-pass + separable blur bloom, ACES
  tonemapping, exposure, saturation/contrast, vignette, film grain and FXAA.
- Distance fog is applied in the terrain, foliage, entity and sky shaders.

### Foliage

- Instanced grass: two crossed tapered quads with four segments, deterministic
  hashed streaming in a 108 m radius, alpha-free (solid geometry) for cheap
  overdraw.
- Instanced bushes and trees: alpha-tested leaf cards, 8-sided tapered trunks.
  Trees are streamed in a 4.6 km radius through a spatial hash; trunk collision
  is exposed to the player and the deer.
- A shared `windField` in the vertex shaders combines low-frequency noise, a
  travelling gust wave and a directional bias. A second `interactionPush` term
  bends grass and canopy cards away from the player and up to eight entities.
- Height-weighted bending, per-instance phase and flutter keep nearby foliage
  lively without breaking the distant silhouette.

### Entities and player

- Low-poly deer with shader-animated legs, wander/flee AI, slope avoidance,
  tree collision and head bob. They feed their positions into the foliage
  interaction uniforms.
- First-person controller with walking, sprinting, jumping, swimming, flying,
  trunk collision and terrain clamping.

### Editor

`Tab` opens a slide-in panel with:

- Quality presets (Low / Medium / High / Ultra).
- Atmosphere: sun elevation, fog density, cloud cover, exposure.
- Wind: direction, strength, speed, gustiness.
- Foliage: grass density, tree density, bush density.
- Rendering: render scale, view distance, bloom, FXAA, film grain.
- World seed and regenerate, save settings, reset, screenshot.

Settings persist in `localStorage` under `voxelscape.settings.v1`.

## Layout

```
index.html              canvas, HUD, editor markup, loading/error overlays
styles.css              UI styling
server.mjs              zero-dependency static server (COOP/COEP)
src/
  main.js               bootstrap, staged loading, game loop, debug hook
  settings.js           defaults + localStorage persistence
  engine/
    gl.js               context, texture/program/buffer helpers
    math.js             mat4/vec3 helpers
    shaderLoader.js     #include-aware shader source loader
    renderer.js         HDR targets, bloom, composite, FXAA
    input.js            pointer lock, keyboard, mouse deltas
    player.js           first-person controller
  world/
    terrainGen.js       seeded noise + heightfield generator
    terrain.worker.js   row-sliced generation worker
    terrain.js          worker pool, texture chains, CPU sampling, spawn finder
    foliage.js          grass/bush/tree streaming, collision grid, draw calls
    entities.js         deer AI and instanced rendering
    textures.js         procedural leaf and bark textures
  shaders/
    common.glsl         noise, fog, log depth, tone helpers
    terrain.vert/frag   ray-marched heightfield
    sky.vert/frag       analytic sky + clouds
    grass.vert/frag     instanced grass with wind
    trunk.vert/frag     instanced trunks
    canopy.vert/frag    alpha-tested leaf cards
    entity.vert/frag    deer
    fullscreen.vert     shared fullscreen triangle
    bright/blur/composite.frag  post-processing
  ui/
    editor.js           editor panel wiring
    hud.js              fps/ms/resolution/instances/position readout
scripts/
  smoke.mjs             headless boot + stats + screenshot smoke test
  vista.mjs             headless vista screenshot from a ridge
```

## Scripts

```bash
npm run smoke   # boot in headless Chromium, print stats, capture screenshot
npm run vista   # capture a 1280x720 vista screenshot
```

Both scripts spawn the static server, use SwiftShader (no GPU required) and
write to `screenshots/` (gitignored). `smoke.mjs` exits non-zero on console
errors or a failed boot.

## Notes on performance

- The terrain cost is per-pixel, not per-vertex. The max-mip chain lets rays skip
  empty space above the surface, so long view distances stay cheap.
- Foliage is streamed in rings around the player. Grass fades out at 92–108 m;
  trees extend to 4.6 km. Rebuilds are throttled by movement distance.
- Render targets run at `renderScale` × canvas size. Lower it on integrated GPUs.
- The editor's presets are the easiest way to trade fidelity for frame rate.

## Roadmap

- Editor-authored foliage placement and wind zones.
- Tree impostor LODs for the far field.
- More species and seasonal colour variation.
- Save/load worlds by seed.
