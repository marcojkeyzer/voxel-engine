import { createNoise, smoothstep } from './terrainGen.js';

const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);

/** Convert a float32 to a half-float bit pattern. */
function toHalf(value) {
  _f32[0] = value;
  const x = _u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;

  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x0200 : 0);
  let e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant = (mant | 0x800000) >> (1 - e);
    let m = mant >> 13;
    const rem = mant & 0x1fff;
    if (rem > 0x1000 || (rem === 0x1000 && (m & 1))) m++;
    return sign | m;
  }

  let m = mant >> 13;
  const rem = mant & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && (m & 1))) {
    m++;
    if (m >= 0x400) {
      m = 0;
      e++;
      if (e >= 0x1f) return sign | 0x7c00;
    }
  }
  return sign | (e << 10) | m;
}

function buildMipChain(data, size, mode) {
  const levels = [{ data, size }];
  let src = data;
  let s = size;
  while (s > 1) {
    const ns = Math.max(1, s >> 1);
    const dst = new Float32Array(ns * ns);
    for (let y = 0; y < ns; y++) {
      const row0 = y * 2 * s;
      const row1 = row0 + s;
      const out = y * ns;
      for (let x = 0; x < ns; x++) {
        const i0 = row0 + x * 2;
        const a = src[i0];
        const b = src[i0 + 1];
        const c = src[row1 + x * 2];
        const d = src[row1 + x * 2 + 1];
        dst[out + x] = mode === 'max' ? Math.max(a, b, c, d) : (a + b + c + d) * 0.25;
      }
    }
    levels.push({ data: dst, size: ns });
    src = dst;
    s = ns;
  }
  return levels;
}

function uploadHeightTexture(gl, levels, { linear, aniso }) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    linear ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_NEAREST,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels.length - 1);
  if (linear && aniso > 1) {
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  for (let i = 0; i < levels.length; i++) {
    const { data, size } = levels[i];
    const half = new Uint16Array(data.length);
    for (let j = 0; j < data.length; j++) half[j] = toHalf(data[j]);
    gl.texImage2D(
      gl.TEXTURE_2D,
      i,
      gl.R16F,
      size,
      size,
      0,
      gl.RED,
      gl.HALF_FLOAT,
      half,
    );
  }
  return tex;
}

// --- matching CPU-side detail noise (same constants as terrain.frag) ---------
const fract = (x) => x - Math.floor(x);

function hash12(x, y) {
  const p3x = fract(x * 0.1031);
  const p3y = fract(y * 0.1031);
  const p3z = fract(x * 0.1031);
  const dot = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  const ax = p3x + dot;
  const ay = p3y + dot;
  const az = p3z + dot;
  return fract((ax + ay) * az);
}

function valueNoise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy);
  const b = hash12(ix + 1, iy);
  const c = hash12(ix, iy + 1);
  const d = hash12(ix + 1, iy + 1);
  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uy;
}

const lerp = (a, b, t) => a + (b - a) * t;

export class Terrain {
  constructor(gl, settings, aniso = 1) {
    this.gl = gl;
    this.settings = settings;
    this.aniso = aniso;

    this.worldSize = 16384;
    this.heightSize = 4096;
    this.seaLevel = 0;

    this.data = null;
    this.heightTexture = null;
    this.maxTexture = null;
    this.minHeight = -100;
    this.maxHeight = 400;
    this.spawn = { x: 0, z: 0, y: 0, yaw: 0 };
    this.noise = createNoise(settings.seed ?? 1337);
    this.workers = [];
    this._generation = 0;
  }

  async generate(seed, onProgress) {
    this.seed = seed;
    this.noise = createNoise(seed);
    const generation = ++this._generation;

    for (const w of this.workers) w.terminate();
    this.workers = [];

    const size = this.heightSize;
    const hardware = navigator.hardwareConcurrency || 4;
    const workerCount = Math.max(2, Math.min(4, hardware - 1));
    const rowsPer = Math.ceil(size / workerCount);
    const slices = new Array(workerCount);
    const progress = new Float32Array(workerCount);
    const active = [];

    for (let i = 0; i < workerCount; i++) {
      const startRow = i * rowsPer;
      const endRow = Math.min(size, startRow + rowsPer);
      if (startRow >= endRow) {
        progress[i] = 1;
        slices[i] = new Float32Array(0);
        continue;
      }
      active.push(i);
    }

    const raw = await new Promise((resolve, reject) => {
      let done = 0;
      let failed = false;

      const fail = (err) => {
        if (failed) return;
        failed = true;
        for (const w of this.workers) w.terminate();
        this.workers = [];
        reject(err);
      };

      if (active.length === 0) {
        resolve();
        return;
      }

      for (const i of active) {
        const startRow = i * rowsPer;
        const endRow = Math.min(size, startRow + rowsPer);
        const worker = new Worker(new URL('./terrain.worker.js', import.meta.url), {
          type: 'module',
        });
        this.workers.push(worker);

        worker.onmessage = (event) => {
          const msg = event.data;
          if (msg.type === 'progress') {
            progress[i] = msg.progress;
            let sum = 0;
            for (let k = 0; k < workerCount; k++) sum += progress[k];
            if (onProgress) onProgress(sum / workerCount);
          } else if (msg.type === 'done') {
            slices[i] = msg.heightmap;
            done++;
            worker.terminate();
            if (done === active.length) resolve();
          } else if (msg.type === 'error') {
            fail(new Error(msg.message));
          }
        };
        worker.onerror = (event) => fail(new Error(event.message || 'Terrain worker failed'));
        worker.postMessage({
          seed,
          size,
          worldSize: this.worldSize,
          startRow,
          endRow,
        });
      }
    });

    for (const w of this.workers) w.terminate();
    this.workers = [];
    if (generation !== this._generation) return;

    const data = new Float32Array(size * size);
    for (let i = 0; i < workerCount; i++) {
      if (slices[i] && slices[i].length) {
        data.set(slices[i], i * rowsPer * size);
      }
    }

    this.data = data;
    this._computeBounds();
    this._uploadTextures();
    this.spawn = this.findSpawn();
  }

  _computeBounds() {
    let min = Infinity;
    let max = -Infinity;
    const data = this.data;
    for (let i = 0; i < data.length; i++) {
      const h = data[i];
      if (h < min) min = h;
      if (h > max) max = h;
    }
    this.minHeight = min;
    this.maxHeight = max;
  }

  _uploadTextures() {
    const gl = this.gl;
    if (this.heightTexture) gl.deleteTexture(this.heightTexture);
    if (this.maxTexture) gl.deleteTexture(this.maxTexture);

    const averageMips = buildMipChain(this.data, this.heightSize, 'average');
    const maxMips = buildMipChain(this.data, this.heightSize, 'max');
    this.heightTexture = uploadHeightTexture(gl, averageMips, {
      linear: true,
      aniso: this.aniso,
    });
    this.maxTexture = uploadHeightTexture(gl, maxMips, {
      linear: false,
      aniso: 1,
    });
  }

  _clampIndex(i, size) {
    return Math.max(0, Math.min(size - 1, i));
  }

  baseHeightAt(x, z) {
    if (!this.data) return 0;
    const size = this.heightSize;
    const u = (x / this.worldSize + 0.5) * size - 0.5;
    const v = (z / this.worldSize + 0.5) * size - 0.5;
    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const fx = u - x0;
    const fz = v - z0;
    const xa = this._clampIndex(x0, size);
    const xb = this._clampIndex(x0 + 1, size);
    const za = this._clampIndex(z0, size);
    const zb = this._clampIndex(z0 + 1, size);
    const d = this.data;
    const h00 = d[za * size + xa];
    const h10 = d[za * size + xb];
    const h01 = d[zb * size + xa];
    const h11 = d[zb * size + xb];
    const top = h00 + (h10 - h00) * fx;
    const bottom = h01 + (h11 - h01) * fx;
    return top + (bottom - top) * fz;
  }

  detailHeight(x, z) {
    const n = valueNoise2(x * 0.12, z * 0.12) * 2 - 1;
    const n2 = valueNoise2(x * 0.35 + 13.1, z * 0.35 - 7.7) * 2 - 1;
    return (n * 1.2 + n2 * 0.35);
  }

  heightAt(x, z) {
    return this.baseHeightAt(x, z) + this.detailHeight(x, z);
  }

  slopeAt(x, z) {
    const e = 2.0;
    const hL = this.heightAt(x - e, z);
    const hR = this.heightAt(x + e, z);
    const hD = this.heightAt(x, z - e);
    const hU = this.heightAt(x, z + e);
    const gx = (hR - hL) / (2 * e);
    const gz = (hU - hD) / (2 * e);
    return Math.hypot(gx, gz);
  }

  forestMask(x, z) {
    const n = this.noise.fbm(x * 0.00078 + 11.0, z * 0.00078 - 7.0, 4);
    return smoothstep(0.40, 0.66, n * 0.5 + 0.5);
  }

  colorAt(x, z, h, slope) {
    const moisture = this.noise.fbm(x * 0.00145 + 3.0, z * 0.00145 - 2.0, 4) * 0.5 + 0.5;
    const forest = this.forestMask(x, z);

    let r = 0.135 + moisture * 0.13;
    let g = 0.235 + moisture * 0.18;
    let b = 0.06 + moisture * 0.05;

    // dry grass / rock / snow by altitude
    const rockMix = smoothstep(0.55, 0.9, slope);
    r = lerp(r, 0.255, rockMix);
    g = lerp(g, 0.235, rockMix);
    b = lerp(b, 0.205, rockMix);

    const high = smoothstep(130, 220, h);
    r = lerp(r, 0.31, high * 0.55);
    g = lerp(g, 0.29, high * 0.55);
    b = lerp(b, 0.26, high * 0.55);

    const snow = smoothstep(185, 260, h) * (1 - smoothstep(0.35, 0.8, slope));
    r = lerp(r, 0.84, snow);
    g = lerp(g, 0.87, snow);
    b = lerp(b, 0.91, snow);

    // forest floor is darker / cooler
    r = lerp(r, 0.08, forest * 0.25);
    g = lerp(g, 0.15, forest * 0.25);
    b = lerp(b, 0.055, forest * 0.25);

    const n = this.noise.noise2(x * 0.35, z * 0.35);
    const v = 0.9 + n * 0.08;
    return [r * v, g * v, b * v];
  }

  findSpawn() {
    const sea = this.seaLevel;
    let best = null;
    let bestScore = -Infinity;
    const step = this.worldSize / 72;

    for (let gz = -this.worldSize * 0.32; gz <= this.worldSize * 0.32; gz += step) {
      for (let gx = -this.worldSize * 0.32; gx <= this.worldSize * 0.32; gx += step) {
        const h = this.heightAt(gx, gz);
        if (h < sea + 3 || h > 260) continue;
        const slope = this.slopeAt(gx, gz);
        if (slope > 0.5) continue;
        const forest = this.forestMask(gx, gz);

        let waterNear = 0;
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          const h2 = this.heightAt(gx + Math.cos(ang) * 110, gz + Math.sin(ang) * 110);
          if (h2 < sea + 0.5) waterNear++;
        }

        // Reward locations with a clear, dramatic mountain view nearby.
        let maxNear = -Infinity;
        let bestNearAng = 0;
        let bestNearR = 0;
        for (let a = 0; a < 16; a++) {
          const ang = (a / 16) * Math.PI * 2;
          for (const r of [900, 1800, 2700]) {
            const h2 = this.heightAt(gx + Math.cos(ang) * r, gz + Math.sin(ang) * r);
            if (h2 > maxNear) {
              maxNear = h2;
              bestNearAng = ang;
              bestNearR = r;
            }
          }
        }

        // Only count the peak if the sightline to it is actually unobstructed.
        let viewScore = 0;
        if (maxNear > h + 12 && bestNearR > 0) {
          const dx = Math.cos(bestNearAng);
          const dz = Math.sin(bestNearAng);
          let clear = true;
          for (let t = 80; t < bestNearR; t += 80) {
            const hh = this.heightAt(gx + dx * t, gz + dz * t);
            const line = h + (maxNear - h) * (t / bestNearR);
            if (hh > line + 2) { clear = false; break; }
          }
          if (clear) {
            // Peaks that are closer read as more dramatic from the spawn.
            const nearBias = 1.0 - (bestNearR - 900) / 2700;
            viewScore = (maxNear - h) * (0.75 + 0.75 * nearBias);
          }
        }

        // Prefer elevated vantage points so the vista reads well.
        const elevation = Math.max(0, h - 45) * 0.35;

        const score =
          -Math.abs(h - 45) * 0.16 -
          slope * 60 +
          forest * 5 +
          waterNear * 2 +
          elevation +
          viewScore;

        if (score > bestScore) {
          bestScore = score;
          best = {
            x: gx,
            z: gz,
            y: h,
            yaw: Math.atan2(Math.cos(bestNearAng), -Math.sin(bestNearAng)),
          };
        }
      }
    }

    if (!best) {
      best = { x: 0, z: 0, y: this.heightAt(0, 0), yaw: 0 };
    }

    best.y = this.heightAt(best.x, best.z);
    return best;
  }

  dispose() {
    for (const w of this.workers) w.terminate();
    this.workers = [];
    if (this.heightTexture) this.gl.deleteTexture(this.heightTexture);
    if (this.maxTexture) this.gl.deleteTexture(this.maxTexture);
    this.heightTexture = null;
    this.maxTexture = null;
  }
}
