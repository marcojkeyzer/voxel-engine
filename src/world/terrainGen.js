/**
 * Procedural terrain generation.
 *
 * A seeded 2D Perlin noise field with domain warping, ridged multifractal
 * mountains, rolling hills and river valleys. The output is a square
 * Float32 heightfield in metres. It is deliberately dependency-free so the
 * same module can run in a Web Worker and in Node for testing.
 */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Build a permutation table + fast 2D Perlin noise. */
export function createNoise(seed = 1337) {
  const perm = new Uint8Array(256);
  for (let i = 0; i < 256; i++) perm[i] = i;

  let s = (seed >>> 0) || 1;
  const rand = () => {
    // xorshift32
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }

  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];

  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  const grad = (hash, x, y) => {
    switch (hash & 7) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      case 3: return -x - y;
      case 4: return x;
      case 5: return -x;
      case 6: return y;
      default: return -y;
    }
  };

  function noise2(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const X = xi & 255;
    const Y = yi & 255;
    const xf = x - xi;
    const yf = y - yi;
    const u = fade(xf);
    const v = fade(yf);

    const aa = p[p[X] + Y];
    const ab = p[p[X] + Y + 1];
    const ba = p[p[X + 1] + Y];
    const bb = p[p[X + 1] + Y + 1];

    const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
    const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v);
  }

  function fbm(x, y, octaves = 5, lacunarity = 2.0, gain = 0.5) {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise2(x * freq, y * freq);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }

  function ridged(x, y, octaves = 5, lacunarity = 2.0, gain = 0.5) {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(noise2(x * freq, y * freq));
      n *= n;
      sum += amp * n;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }

  return { noise2, fbm, ridged, perm: p };
}

/**
 * The main landscape shape, in metres. `x` and `z` are world-space metres.
 * Sea level is 0.
 */
export function makeTerrainHeight(noise) {
  const { noise2, fbm, ridged } = noise;

  return function terrainHeight(x, z) {
    // Large scale domain warp so coastlines and ridges are not axis-aligned.
    const wx = x + 1050 * noise2(x * 0.00017 + 11.3, z * 0.00017 - 7.1);
    const wz = z + 1050 * noise2(x * 0.00017 - 3.7, z * 0.00017 + 5.9);

    // Continental shelf / ocean basins.
    const cont = fbm(wx * 0.000052, wz * 0.000052, 6);
    const contMask = smoothstep(-0.28, 0.34, cont);

    // Ridged mountain chains, gated by a slow mask. Two scales of ridged
    // noise are combined so ranges have broad shoulders and sharp summits.
    const mount = ridged(wx * 0.000125 + 4.2, wz * 0.000125 - 2.7, 7);
    const mountFine = ridged(wx * 0.00042 - 9.4, wz * 0.00042 + 6.1, 5);
    const mountMask = smoothstep(
      0.20,
      0.68,
      fbm(wx * 0.000085 - 8.0, wz * 0.000085 + 2.0, 4) * 0.5 + 0.5,
    );

    const mountains = (mount * 0.78 + mountFine * 0.22) * mountMask;
    let h = -70 + contMask * 122 + (mountains - 0.30 * mountMask) * 900;

    // Rolling hills and mid-scale relief.
    h += fbm(wx * 0.00088, wz * 0.00088, 6) * 30 * smoothstep(0.04, 0.46, contMask);

    // Winding river valleys carved into the lowlands.
    const river = Math.abs(fbm(wx * 0.00034 + 21.0, wz * 0.00034 - 13.0, 4));
    h -= (1 - smoothstep(0.0, 0.13, river)) * 19;

    // Medium/fine relief. The very fine detail is added again in the shader
    // and on the CPU so the 4 m heightfield stays crisp up close.
    h += fbm(x * 0.0058, z * 0.0058, 4) * 2.8;
    h += fbm(x * 0.027, z * 0.027, 3) * 0.65;

    return h;
  };
}

/**
 * Generate a square heightfield.
 * @param {object} opts
 * @param {number} opts.seed
 * @param {number} opts.size           texture resolution (power of two)
 * @param {number} opts.worldSize      world extent in metres
 * @param {(p:number, y:number, total:number)=>void} [opts.onProgress]
 * @returns {Float32Array}
 */
export function generateHeightmap({ seed = 1337, size = 4096, worldSize = 16384, startRow = 0, endRow = size, onProgress } = {}) {
  const noise = createNoise(seed);
  const heightAt = makeTerrainHeight(noise);
  const rows = Math.max(0, endRow - startRow);
  const data = new Float32Array(rows * size);
  const inv = worldSize / size;
  const half = worldSize * 0.5;

  for (let y = startRow; y < endRow; y++) {
    const z = (y + 0.5) * inv - half;
    const row = (y - startRow) * size;
    for (let x = 0; x < size; x++) {
      const wx = (x + 0.5) * inv - half;
      data[row + x] = heightAt(wx, z);
    }
    if (onProgress && ((y - startRow) % 16 === 0 || y === endRow - 1)) {
      onProgress((y - startRow + 1) / Math.max(1, rows), y - startRow, rows);
    }
  }
  return data;
}
