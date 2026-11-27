import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const port = 5174;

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
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  localStorage.setItem('voxelscape.settings.v1', JSON.stringify({
    renderScale: 0.75,
    viewDistance: 14000,
    grassDensity: 1.0,
    treeDensity: 1.0,
    quality: 'medium',
    bloom: true,
    fogDensity: 0.00008,
  }));
});
const errors = [];
page.on('console', (msg) => {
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

  await sleep(2500);

  // Teleport to a ridge looking toward the tallest peak in view.
  const info = await page.evaluate(() => {
    const v = window.__voxelscape;
    const p = v.player;
    // Move up a little and look level toward the peak.
    p.position[1] = v.terrain.heightAt(p.position[0], p.position[2]) + 12;
    p.pitch = 0.02;
    p.velocity[1] = 0;
    p.updateCamera?.(0.016);
    return { pos: p.position.slice(), yaw: p.yaw, pitch: p.pitch, spawn: v.terrain.spawn };
  });
  console.log('VISTA:', JSON.stringify(info));
  await sleep(1200);

  mkdirSync(resolve(root, 'screenshots'), { recursive: true });
  await page.screenshot({ path: resolve(root, 'screenshots/vista.png'), timeout: 120000 });
  console.log('screenshot: screenshots/vista.png');
} catch (err) {
  console.error('VISTA FAILED:', err);
  process.exitCode = 1;
} finally {
  console.log('--- console errors ---');
  console.log(errors.length ? errors.join('\n') : '(none)');
  await browser.close();
  server.kill('SIGTERM');
}
