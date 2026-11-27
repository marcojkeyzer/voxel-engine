import { createContext } from './engine/gl.js';
import { Terrain } from './world/terrain.js';
import { Foliage } from './world/foliage.js';
import { Entities } from './world/entities.js';
import { Player } from './engine/player.js';
import { Input } from './engine/input.js';
import { Renderer } from './engine/renderer.js';
import { Editor } from './ui/editor.js';
import { HUD } from './ui/hud.js';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from './settings.js';

const canvas = document.getElementById('view');
const loadingEl = document.getElementById('loading');
const loadingBar = document.getElementById('loading-bar');
const loadingText = document.getElementById('loading-text');
const loadingMeta = document.getElementById('loading-meta');
const errorEl = document.getElementById('error');
const errorText = document.getElementById('error-text');

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
const yieldToUI = () => new Promise((r) => setTimeout(r, 0));

function setLoading(progress, text, meta) {
  loadingEl?.classList.remove('done');
  if (loadingBar) loadingBar.style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
  if (text && loadingText) loadingText.textContent = text;
  if (meta && loadingMeta) loadingMeta.textContent = meta;
}

function hideLoading() {
  loadingEl?.classList.add('done');
}

function showError(err) {
  hideLoading();
  if (errorEl) errorEl.hidden = false;
  if (errorText) {
    errorText.textContent = err?.stack || err?.message || String(err);
  }
  console.error(err);
}

document.getElementById('error-close')?.addEventListener('click', () => {
  if (errorEl) errorEl.hidden = true;
});

async function boot() {
  try {
    const { gl, colorFloat, aniso } = createContext(canvas);
    const settings = loadSettings();
    const terrain = new Terrain(gl, settings, aniso);
    const input = new Input(canvas);
    const hud = new HUD();

    const state = {
      gl,
      settings,
      terrain,
      input,
      hud,
      foliage: null,
      player: null,
      entities: null,
      renderer: null,
      editor: null,
      busy: false,
    };

    setLoading(0.01, 'Raising continents…', 'generating heightfield');
    await terrain.generate(settings.seed, (p) => {
      setLoading(0.02 + p * 0.62, 'Raising continents…', `heightfield ${Math.round(p * 100)}%`);
    });

    setLoading(0.66, 'Growing forests…', 'placing trees');
    await yieldToUI();
    const foliage = new Foliage(gl, terrain, settings);
    foliage.rebuildTrees([terrain.spawn.x, terrain.spawn.z], true);

    setLoading(0.76, 'Growing forests…', 'placing bushes');
    await yieldToUI();
    foliage.rebuildBushes([terrain.spawn.x, terrain.spawn.z], true);

    setLoading(0.86, 'Seeding grass…', 'placing grass');
    await yieldToUI();
    foliage.rebuildGrass([terrain.spawn.x, terrain.spawn.z], true);

    const player = new Player(terrain, foliage, settings, terrain.spawn);
    player.fly = settings.fly;
    const entities = new Entities(gl, terrain, foliage, settings, terrain.spawn);

    setLoading(0.92, 'Compiling shaders…', 'building render pipeline');
    await yieldToUI();
    const renderer = new Renderer(canvas, gl, colorFloat, settings);
    await renderer.init();
    renderer.resize(window.innerWidth, window.innerHeight, dpr());

    Object.assign(state, { foliage, player, entities, renderer });

    const editor = new Editor(settings, {
      onSettingChange(key, value) {
        if (key === 'renderScale') {
          renderer.resize(window.innerWidth, window.innerHeight, dpr());
        } else if (key === 'grassDensity') {
          foliage.rebuildGrass(player.position, true);
          foliage.rebuildBushes(player.position, true);
        } else if (key === 'treeDensity') {
          foliage.rebuildTrees(player.position, true);
        } else if (key === 'fly') {
          player.fly = !!value;
        }
      },
      onPreset() {
        renderer.resize(window.innerWidth, window.innerHeight, dpr());
        foliage.rebuildGrass(player.position, true);
        foliage.rebuildBushes(player.position, true);
        foliage.rebuildTrees(player.position, true);
        player.fly = settings.fly;
      },
      onRegenerate(seed) {
        regenerate(seed);
      },
      onReset() {
        resetWorld();
      },
      onScreenshot() {
        screenshotRequested = true;
      },
      onToast(msg) {
        hud.toast(msg);
      },
      onOpen() {
        input.exitLock();
      },
      onClose() {},
    });
    state.editor = editor;

    window.__voxelscape = {
      settings, terrain, foliage, entities, renderer, player, state, hud, editor,
      getStats: () => ({
        fps: 0,
        terrain: { min: terrain.minHeight, max: terrain.maxHeight, spawn: terrain.spawn },
        instances: {
          grass: foliage.stats?.grass ?? 0,
          trees: foliage.stats?.trees ?? 0,
          bushes: foliage.stats?.bushes ?? 0,
        },
        player: { position: player.position, yaw: player.yaw, pitch: player.pitch },
        render: { width: renderer.renderWidth, height: renderer.renderHeight },
      }),
    };

    // ---------------------------------------------------------------- resize --
    const onResize = () => {
      renderer.resize(window.innerWidth, window.innerHeight, dpr());
    };
    window.addEventListener('resize', onResize);

    // ------------------------------------------------------------ key actions --
    input.onKeyDown((code) => {
      if (code === 'Tab') {
        editor.toggle();
        if (editor.isOpen()) input.exitLock();
      } else if (code === 'KeyH') {
        hud.toggleVisible();
      } else if (code === 'KeyF') {
        settings.fly = !settings.fly;
        player.fly = settings.fly;
        editor.refresh();
        hud.toast(settings.fly ? 'Fly mode enabled' : 'Fly mode disabled');
      } else if (code === 'KeyR') {
        player.respawn(terrain.spawn);
        hud.toast('Respawned at a scenic spot');
      } else if (code === 'KeyP') {
        screenshotRequested = true;
      } else if (code === 'Escape') {
        if (editor.isOpen()) editor.close();
      }
    });

    // ------------------------------------------------------------- regeneration --
    async function regenerate(seed) {
      if (state.busy) return;
      state.busy = true;
      try {
        setLoading(0.02, 'Regenerating world…', 'generating heightfield');
        await terrain.generate(seed, (p) => {
          setLoading(0.02 + p * 0.62, 'Regenerating world…', `heightfield ${Math.round(p * 100)}%`);
        });
        setLoading(0.68, 'Replanting forests…', 'placing trees');
        await yieldToUI();
        player.respawn(terrain.spawn);
        foliage.rebuildTrees(player.position, true);
        setLoading(0.80, 'Replanting forests…', 'placing bushes');
        await yieldToUI();
        foliage.rebuildBushes(player.position, true);
        setLoading(0.88, 'Seeding grass…', 'placing grass');
        await yieldToUI();
        foliage.rebuildGrass(player.position, true);
        state.entities = new Entities(gl, terrain, foliage, settings, terrain.spawn);
        setLoading(1, 'Ready', '');
        hideLoading();
        hud.toast('World regenerated');
      } catch (err) {
        showError(err);
      } finally {
        state.busy = false;
      }
    }

    async function resetWorld() {
      const oldSeed = settings.seed;
      Object.assign(settings, DEFAULT_SETTINGS);
      editor.refresh();
      player.fly = settings.fly;
      renderer.resize(window.innerWidth, window.innerHeight, dpr());
      foliage.rebuildGrass(player.position, true);
      foliage.rebuildBushes(player.position, true);
      foliage.rebuildTrees(player.position, true);
      saveSettings(settings);
      if (oldSeed !== settings.seed) {
        await regenerate(settings.seed);
      } else {
        hud.toast('Settings reset');
      }
    }

    // --------------------------------------------------------------- screenshot --
    let screenshotRequested = false;
    function captureScreenshot() {
      try {
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `voxelscape-${Date.now()}.png`;
        a.click();
        hud.toast('Screenshot saved');
      } catch (err) {
        hud.toast('Screenshot failed');
        console.error(err);
      }
    }

    // ---------------------------------------------------------------- game loop --
    let last = performance.now();
    let time = 0;
    let fps = 60;
    let hudTimer = 0;

    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
      last = now;
      time += dt;

      if (!state.busy) {
        player.update(dt, input, time);
        entities.update(dt, player.position, time);
        foliage.rebuildGrass(player.position);
        foliage.rebuildBushes(player.position);
        foliage.rebuildTrees(player.position);
      }

      renderer.render(
        { terrain, foliage: state.foliage, entities: state.entities, player, settings },
        time,
        dt,
      );

      if (screenshotRequested) {
        screenshotRequested = false;
        captureScreenshot();
      }

      hudTimer += dt;
      if (hudTimer >= 0.2) {
        hudTimer = 0;
        const instant = 1 / dt;
        fps = fps * 0.88 + instant * 0.12;
        hud.update({
          fps,
          ms: dt * 1000,
          renderWidth: renderer.renderWidth,
          renderHeight: renderer.renderHeight,
          instances: state.foliage.totalInstances,
          x: player.position[0],
          y: player.position[1],
          z: player.position[2],
        });
        hud.setWeather(settings.timeOfDay, settings.cloudCover);
      }
    };

    document.addEventListener('visibilitychange', () => {
      last = performance.now();
    });

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      showError(new Error('WebGL context lost. Reload the page to continue.'));
    });

    setLoading(1, 'Ready', '');
    hideLoading();
    requestAnimationFrame(frame);
  } catch (err) {
    showError(err);
  }
}

boot();
