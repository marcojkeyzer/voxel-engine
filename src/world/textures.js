import { createTextureFromCanvas } from '../engine/gl.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawLeaf(ctx, x, y, size, angle, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.55);
  ctx.bezierCurveTo(size * 0.42, -size * 0.25, size * 0.34, size * 0.28, 0, size * 0.55);
  ctx.bezierCurveTo(-size * 0.34, size * 0.28, -size * 0.42, -size * 0.25, 0, -size * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function makeLeafTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(0x51ee7);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.47;

  // A soft, irregular crown silhouette. Leaves are denser toward the centre.
  for (let i = 0; i < 900; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.62) * maxR;
    const x = cx + Math.cos(a) * r * (0.95 + rand() * 0.12);
    const y = cy + Math.sin(a) * r * 0.92;
    const edge = 1 - r / maxR;
    const hue = 78 + rand() * 34;
    const sat = 34 + rand() * 34;
    const light = 36 + rand() * 34 + edge * 14;
    const color = `hsl(${hue.toFixed(1)} ${sat.toFixed(1)}% ${light.toFixed(1)}%)`;
    const leafSize = (11 + rand() * 22) * (0.55 + edge * 0.7);
    drawLeaf(ctx, x, y, leafSize, rand() * Math.PI * 2, color, 0.42 + rand() * 0.48);
  }

  // A few brighter sunlit leaves.
  for (let i = 0; i < 130; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.8) * maxR * 0.75;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r * 0.9;
    const color = `hsl(${82 + rand() * 28} ${42 + rand() * 30}% ${55 + rand() * 22}%)`;
    drawLeaf(ctx, x, y, 9 + rand() * 17, rand() * Math.PI * 2, color, 0.65 + rand() * 0.35);
  }

  // Darken the interior slightly to suggest depth.
  const grad = ctx.createRadialGradient(cx, cy, maxR * 0.08, cx, cy, maxR);
  grad.addColorStop(0, 'rgba(0,12,0,0.14)');
  grad.addColorStop(0.55, 'rgba(0,12,0,0.04)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  return canvas;
}

function makeBarkTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(0xba4c);

  ctx.fillStyle = '#4b3829';
  ctx.fillRect(0, 0, size, size);

  // Vertical bark strips.
  for (let i = 0; i < 260; i++) {
    const x = rand() * size;
    const w = 1 + rand() * 7;
    const h = 40 + rand() * 220;
    const y = rand() * size - h * 0.5;
    const light = 12 + rand() * 24;
    ctx.globalAlpha = 0.18 + rand() * 0.3;
    ctx.fillStyle = `hsl(${22 + rand() * 12} ${22 + rand() * 20}% ${light}%)`;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, w * 0.5);
    ctx.fill();
  }

  // Knots and noise.
  for (let i = 0; i < 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 4;
    ctx.globalAlpha = 0.18 + rand() * 0.35;
    ctx.fillStyle = rand() > 0.5 ? '#2b1c12' : '#6b5139';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 2.2, r, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  return canvas;
}

export function createFoliageTextures(gl, aniso = 1) {
  const leaf = makeLeafTexture();
  const bark = makeBarkTexture();
  return {
    leafTexture: createTextureFromCanvas(gl, leaf, { aniso }),
    barkTexture: createTextureFromCanvas(gl, bark, { aniso }),
    leafCanvas: leaf,
    barkCanvas: bark,
  };
}
