import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const port = 5173;

const server = spawn(process.execPath, ['server.mjs', String(port)], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(600);

const browser = await chromium.launch({
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
  ],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  localStorage.setItem('voxelscape.settings.v1', JSON.stringify({
    renderScale: 0.5,
    viewDistance: 12000,
    grassDensity: 1.0,
    treeDensity: 1.0,
    quality: 'low',
    bloom: false,
    fogDensity: 0.00013,
  }));
});
const errors = [];
const logs = [];
page.on('console', (msg) => {
  logs.push(`[${msg.type()}] ${msg.text()}`);
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.stack || err.message}`));

try {
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    const error = document.getElementById('error');
    return (loading && loading.classList.contains('done')) || (error && !error.hidden);
  }, { timeout: 120000 });

  const errorVisible = await page.evaluate(() => {
    const e = document.getElementById('error');
    return e && !e.hidden ? e.textContent : null;
  });
  if (errorVisible) {
    console.error('ERROR OVERLAY:', errorVisible);
  }

  await sleep(1500);
  const stats = await page.evaluate(() => window.__voxelscape?.getStats?.() ?? null);
  console.log('STATS:', JSON.stringify(stats, null, 2));

  const direct = await page.evaluate(() => {
    const v = window.__voxelscape;
    return {
      settings: v?.settings,
      foliageStats: v?.foliage?.stats,
      counts: v ? { grass: v.foliage.grassCount, bushes: v.foliage.bushCount, trees: v.foliage.treeCount } : null,
      centers: v ? { grass: v.foliage.grassCenter, bush: v.foliage.bushCenter, tree: v.foliage.treeCenter } : null,
    };
  });
  console.log('DIRECT:', JSON.stringify(direct, null, 2));

  mkdirSync(resolve(root, 'screenshots'), { recursive: true });
  await page.screenshot({ path: resolve(root, 'screenshots/smoke.png'), timeout: 120000 });
  console.log('screenshot: screenshots/smoke.png');

  const glInfo = await page.evaluate(() => {
    const c = document.getElementById('view');
    const gl = c?.getContext('webgl2');
    if (!gl) return null;
    return {
      version: gl.getParameter(gl.VERSION),
      renderer: gl.getParameter(gl.RENDERER),
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      extensions: {
        colorFloat: !!gl.getExtension('EXT_color_buffer_float'),
        floatLinear: !!gl.getExtension('OES_texture_float_linear'),
        aniso: !!gl.getExtension('EXT_texture_filter_anisotropic'),
      },
    };
  });
  console.log('GL:', JSON.stringify(glInfo, null, 2));
} catch (err) {
  console.error('SMOKE TEST FAILED:', err);
  try {
    await page.screenshot({ path: resolve(root, 'screenshots/failure.png'), timeout: 120000 });
  } catch {}
  process.exitCode = 1;
} finally {
  console.log('--- console errors ---');
  console.log(errors.length ? errors.join('\n') : '(none)');
  if (process.env.SMOKE_LOGS) {
    console.log('--- console logs ---');
    console.log(logs.join('\n'));
  }
  await browser.close();
  server.kill('SIGTERM');
}
