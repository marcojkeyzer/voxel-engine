/**
 * Dense instanced foliage:
 *  - grass blades (2 crossed tapered quads)
 *  - bushes (reuse the canopy cards at a smaller scale)
 *  - trees (instanced trunk + 6 alpha-tested canopy cards)
 *
 * Everything is deterministic from world coordinates so streaming around the
 * player never pops or swims.
 */

const TAU = Math.PI * 2;

function hash2(x, z, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

function makeGrassGeometry(gl) {
  const positions = [];
  const normals = [];
  const indices = [];
  const segments = 4;

  for (let quad = 0; quad < 2; quad++) {
    const base = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const y = i / segments;
      const w = 1 - 0.82 * y;
      if (quad === 0) {
        positions.push(-0.5 * w, y, 0, 0.5 * w, y, 0);
        normals.push(0, 0, 1, 0, 0, 1);
      } else {
        positions.push(0, y, -0.5 * w, 0, y, 0.5 * w);
        normals.push(1, 0, 0, 1, 0, 0);
      }
    }
    for (let i = 0; i < segments; i++) {
      const a = base + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
    indexCount: indices.length,
  };
}

function makeTrunkGeometry(gl) {
  const sides = 8;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let ring = 0; ring < 2; ring++) {
    const y = ring;
    const radius = ring === 0 ? 1.0 : 0.62;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      positions.push(c * radius, y, s * radius);
      normals.push(c, 0.15, s);
      uvs.push(i / sides, ring);
    }
  }

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const b0 = i;
    const b1 = next;
    const t0 = sides + i;
    const t1 = sides + next;
    indices.push(b0, t0, b1, b1, t0, t1);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
    indexCount: indices.length,
  };
}

function makeCanopyGeometry() {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const layers = [
    { y: 0.0, scale: 1.0 },
    { y: 0.55, scale: 0.62 },
  ];

  for (const layer of layers) {
    for (let q = 0; q < 3; q++) {
      const angle = (q / 3) * Math.PI;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      // Tilt each card out of the vertical plane so the crown reads as a
      // cluster of leaves rather than a flat cross of quads.
      const tilt = (q % 2 === 0 ? 1 : -1) * (0.30 + layer.y * 0.16);
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      const base = positions.length / 3;
      const sx = layer.scale;
      const sy = layer.scale;
      const corners = [
        [-sx, -sy],
        [sx, -sy],
        [sx, sy],
        [-sx, sy],
      ];
      for (const [x, y] of corners) {
        const ty = y * ct;
        const tz = y * st;
        positions.push(x * c - tz * s, layer.y + ty, x * s + tz * c);
        normals.push(s * ct, st, c * ct);
        uvs.push((x + 1) * 0.5, (y + 1) * 0.5);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
    indexCount: indices.length,
  };
}

// ---------------------------------------------------------------------------
// GPU helpers
// ---------------------------------------------------------------------------

function createBaseBuffers(gl, geometry) {
  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.STATIC_DRAW);

  const normalBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, geometry.normals, gl.STATIC_DRAW);

  let uvBuffer = null;
  if (geometry.uvs) {
    uvBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.uvs, gl.STATIC_DRAW);
  }

  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);

  return {
    positionBuffer,
    normalBuffer,
    uvBuffer,
    indexBuffer,
    indexCount: geometry.indexCount,
    indexType: gl.UNSIGNED_SHORT,
  };
}

function createInstanceBuffers(gl) {
  const posBuffer = gl.createBuffer();
  const paramsBuffer = gl.createBuffer();
  const colorBuffer = gl.createBuffer();
  return { posBuffer, paramsBuffer, colorBuffer };
}

function createVAO(gl, base, instance, hasUv, instanceLocations) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, base.positionBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, base.normalBuffer);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  if (hasUv) {
    gl.bindBuffer(gl.ARRAY_BUFFER, base.uvBuffer);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
  }

  const [posLoc, paramsLoc, colorLoc] = instanceLocations;
  gl.bindBuffer(gl.ARRAY_BUFFER, instance.posBuffer);
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(posLoc, 1);

  gl.bindBuffer(gl.ARRAY_BUFFER, instance.paramsBuffer);
  gl.enableVertexAttribArray(paramsLoc);
  gl.vertexAttribPointer(paramsLoc, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(paramsLoc, 1);

  gl.bindBuffer(gl.ARRAY_BUFFER, instance.colorBuffer);
  gl.enableVertexAttribArray(colorLoc);
  gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(colorLoc, 1);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, base.indexBuffer);
  gl.bindVertexArray(null);
  return vao;
}

function uploadInstances(gl, buffers, pos, params, colors, count, usage) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.posBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, pos.subarray(0, count * 3), usage);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.paramsBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, params.subarray(0, count * 4), usage);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.colorBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, colors.subarray(0, count * 3), usage);
}

// ---------------------------------------------------------------------------
// Foliage
// ---------------------------------------------------------------------------

export class Foliage {
  constructor(gl, terrain, settings) {
    this.gl = gl;
    this.terrain = terrain;
    this.settings = settings;

    this.grassGeometry = makeGrassGeometry(gl);
    this.trunkGeometry = makeTrunkGeometry(gl);
    this.canopyGeometry = makeCanopyGeometry();

    this.grassBase = createBaseBuffers(gl, this.grassGeometry);
    this.trunkBase = createBaseBuffers(gl, this.trunkGeometry);
    this.canopyBase = createBaseBuffers(gl, this.canopyGeometry);

    this.grassInstances = createInstanceBuffers(gl);
    this.bushInstances = createInstanceBuffers(gl);
    this.treeInstances = createInstanceBuffers(gl);

    this.grassVAO = createVAO(gl, this.grassBase, this.grassInstances, false, [2, 3, 4]);
    this.trunkVAO = createVAO(gl, this.trunkBase, this.treeInstances, true, [3, 4, 5]);
    this.canopyVAO = createVAO(gl, this.canopyBase, this.treeInstances, true, [3, 4, 5]);
    this.bushVAO = createVAO(gl, this.canopyBase, this.bushInstances, true, [3, 4, 5]);

    this.grassCount = 0;
    this.bushCount = 0;
    this.treeCount = 0;

    this.grassCenter = null;
    this.bushCenter = null;

    this.treePositions = null;
    this.treeParams = null;
    this.treeCellSize = 18;
    this.treeGrid = new Map();

    this.stats = { grass: 0, bushes: 0, trees: 0 };
  }

  // -------------------------------------------------------------------------
  // Grass
  // -------------------------------------------------------------------------
  rebuildGrass(playerPos, force = false) {
    const px = playerPos[0];
    const pz = playerPos.length >= 3 ? playerPos[2] : playerPos[1];
    if (!force && this.grassCenter) {
      const dx = px - this.grassCenter[0];
      const dz = pz - this.grassCenter[1];
      if (dx * dx + dz * dz < 34 * 34) return false;
    }

    const terrain = this.terrain;
    const gl = this.gl;
    const radius = 108;
    const cell = 0.45;
    const minX = Math.floor((px - radius) / cell);
    const maxX = Math.ceil((px + radius) / cell);
    const minZ = Math.floor((pz - radius) / cell);
    const maxZ = Math.ceil((pz + radius) / cell);
    const maxCount = (maxX - minX + 1) * (maxZ - minZ + 1);

    const pos = new Float32Array(maxCount * 3);
    const params = new Float32Array(maxCount * 4);
    const colors = new Float32Array(maxCount * 3);
    let count = 0;
    const sea = terrain.seaLevel;
    const density = Math.max(0, Math.min(1.5, this.settings.grassDensity ?? 1)) * 0.95;
    const seed = (this.settings.seed ?? 1337) | 0;

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const h1 = hash2(x, z, seed + 1);
        const h2 = hash2(x, z, seed + 2);
        const h3 = hash2(x, z, seed + 3);
        const h4 = hash2(x, z, seed + 4);

        const wx = (x + 0.5) * cell + (h1 - 0.5) * cell * 0.95;
        const wz = (z + 0.5) * cell + (h2 - 0.5) * cell * 0.95;
        const dx = wx - px;
        const dz = wz - pz;
        if (dx * dx + dz * dz > radius * radius) continue;

        const h = terrain.heightAt(wx, wz);
        if (h < sea + 0.35 || h > 205) continue;
        const slope = terrain.slopeAt(wx, wz);
        if (slope > 0.9) continue;
        if (h3 > density) continue;

        const c = terrain.colorAt(wx, wz, h, slope);
        const n = terrain.noise.noise2(wx * 0.55, wz * 0.55);
        const i3 = count * 3;
        const i4 = count * 4;

        pos[i3] = wx;
        pos[i3 + 1] = h + 0.02;
        pos[i3 + 2] = wz;

        params[i4] = h4 * TAU;
        params[i4 + 1] = 0.22 + h1 * 0.52;
        params[i4 + 2] = 0.032 + h2 * 0.04;
        params[i4 + 3] = h3 * TAU;

        colors[i3] = clamp01(c[0] * 0.58 + 0.018 + n * 0.018);
        colors[i3 + 1] = clamp01(c[1] * 1.14 + 0.032 + n * 0.032);
        colors[i3 + 2] = clamp01(c[2] * 0.56 + 0.008);

        count++;
      }
    }

    uploadInstances(gl, this.grassInstances, pos, params, colors, count, gl.DYNAMIC_DRAW);
    this.grassCount = count;
    this.grassCenter = [px, pz];
    this.stats.grass = count;
    return true;
  }

  // -------------------------------------------------------------------------
  // Bushes
  // -------------------------------------------------------------------------
  rebuildBushes(playerPos, force = false) {
    const px = playerPos[0];
    const pz = playerPos.length >= 3 ? playerPos[2] : playerPos[1];
    if (!force && this.bushCenter) {
      const dx = px - this.bushCenter[0];
      const dz = pz - this.bushCenter[1];
      if (dx * dx + dz * dz < 42 * 42) return false;
    }

    const terrain = this.terrain;
    const gl = this.gl;
    const radius = 180;
    const cell = 1.25;
    const minX = Math.floor((px - radius) / cell);
    const maxX = Math.ceil((px + radius) / cell);
    const minZ = Math.floor((pz - radius) / cell);
    const maxZ = Math.ceil((pz + radius) / cell);
    const maxCount = (maxX - minX + 1) * (maxZ - minZ + 1);

    const pos = new Float32Array(maxCount * 3);
    const params = new Float32Array(maxCount * 4);
    const colors = new Float32Array(maxCount * 3);
    let count = 0;
    const sea = terrain.seaLevel;
    const seed = (this.settings.seed ?? 1337) | 0;
    const density = Math.max(0, Math.min(1.5, this.settings.grassDensity ?? 1));

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const h1 = hash2(x, z, seed + 11);
        const h2 = hash2(x, z, seed + 12);
        const h3 = hash2(x, z, seed + 13);
        const h4 = hash2(x, z, seed + 14);

        const wx = (x + 0.5) * cell + (h1 - 0.5) * cell * 0.9;
        const wz = (z + 0.5) * cell + (h2 - 0.5) * cell * 0.9;
        const dx = wx - px;
        const dz = wz - pz;
        if (dx * dx + dz * dz > radius * radius) continue;

        const h = terrain.heightAt(wx, wz);
        if (h < sea + 1.0 || h > 175) continue;
        const slope = terrain.slopeAt(wx, wz);
        if (slope > 0.62) continue;

        const forest = terrain.forestMask(wx, wz);
        const prob = (0.055 + forest * 0.16) * density;
        if (h3 > prob) continue;

        const c = terrain.colorAt(wx, wz, h, slope);
        const i3 = count * 3;
        const i4 = count * 4;

        pos[i3] = wx;
        pos[i3 + 1] = h;
        pos[i3 + 2] = wz;

        params[i4] = 0.12;
        params[i4 + 1] = 0.04;
        params[i4 + 2] = 0.45 + h1 * 0.80;
        params[i4 + 3] = h4 * TAU;

        colors[i3] = clamp01(c[0] * 0.45 + 0.01);
        colors[i3 + 1] = clamp01(c[1] * 1.12 + 0.025);
        colors[i3 + 2] = clamp01(c[2] * 0.48 + 0.01);

        count++;
      }
    }

    uploadInstances(gl, this.bushInstances, pos, params, colors, count, gl.DYNAMIC_DRAW);
    this.bushCount = count;
    this.bushCenter = [px, pz];
    this.stats.bushes = count;
    return true;
  }

  // -------------------------------------------------------------------------
  // Trees
  // -------------------------------------------------------------------------
  rebuildTrees(playerPos, force = false) {
    const terrain = this.terrain;
    const gl = this.gl;
    const [px, pz] = playerPos;

    if (!force && this.treeCenter) {
      const dx = px - this.treeCenter[0];
      const dz = pz - this.treeCenter[1];
      if (dx * dx + dz * dz < 1200 * 1200) return false;
    }

    const radius = 4600;
    const cell = 10;
    const minX = Math.floor((px - radius) / cell);
    const maxX = Math.ceil((px + radius) / cell);
    const minZ = Math.floor((pz - radius) / cell);
    const maxZ = Math.ceil((pz + radius) / cell);
    const maxCount = (maxX - minX + 1) * (maxZ - minZ + 1);

    const pos = new Float32Array(maxCount * 3);
    const params = new Float32Array(maxCount * 4);
    const colors = new Float32Array(maxCount * 3);
    let count = 0;
    const sea = terrain.seaLevel;
    const seed = (this.settings.seed ?? 1337) | 0;
    const density = Math.max(0, Math.min(1.5, this.settings.treeDensity ?? 1));

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const h1 = hash2(x, z, seed + 21);
        const h2 = hash2(x, z, seed + 22);
        const h3 = hash2(x, z, seed + 23);
        const h4 = hash2(x, z, seed + 24);

        const wx = (x + 0.5) * cell + (h1 - 0.5) * cell * 0.92;
        const wz = (z + 0.5) * cell + (h2 - 0.5) * cell * 0.92;
        const dx = wx - px;
        const dz = wz - pz;
        if (dx * dx + dz * dz > radius * radius) continue;

        const h = terrain.heightAt(wx, wz);
        if (h < sea + 2.2 || h > 235) continue;
        const slope = terrain.slopeAt(wx, wz);
        if (slope > 0.58) continue;

        // Keep the immediate spawn point clear so the first view is not
        // blocked by a trunk.
        const sx = terrain.spawn?.x ?? 0;
        const sz = terrain.spawn?.z ?? 0;
        const sdx = wx - sx;
        const sdz = wz - sz;
        if (sdx * sdx + sdz * sdz < 16) continue;

        const forest = terrain.forestMask(wx, wz);
        const prob = (0.025 + forest * 0.22) * density;
        if (h3 > prob) continue;

        const c = terrain.colorAt(wx, wz, h, slope);
        const i3 = count * 3;
        const i4 = count * 4;

        pos[i3] = wx;
        pos[i3 + 1] = h;
        pos[i3 + 2] = wz;

        params[i4] = 3.2 + h1 * 6.8;          // trunk height
        params[i4 + 1] = 0.13 + h2 * 0.16;    // trunk radius
        params[i4 + 2] = 1.35 + h3 * 2.35;    // canopy radius
        params[i4 + 3] = h4 * TAU;            // rotation

        const tint = 0.80 + h1 * 0.35;
        colors[i3] = clamp01(c[0] * 0.56 * tint + 0.010);
        colors[i3 + 1] = clamp01(c[1] * 1.16 * tint + 0.018);
        colors[i3 + 2] = clamp01(c[2] * 0.56 * tint + 0.008);

        count++;
      }
    }

    uploadInstances(gl, this.treeInstances, pos, params, colors, count, gl.STATIC_DRAW);
    this.treeCount = count;
    this.treeCenter = [px, pz];
    this.stats.trees = count;

    this.treePositions = pos;
    this.treeParams = params;
    this._buildTreeGrid(count);
    return true;
  }

  _buildTreeGrid(count) {
    const grid = new Map();
    const cell = this.treeCellSize;
    const pos = this.treePositions;
    for (let i = 0; i < count; i++) {
      const x = pos[i * 3];
      const z = pos[i * 3 + 2];
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      let list = grid.get(key);
      if (!list) {
        list = [];
        grid.set(key, list);
      }
      list.push(i);
    }
    this.treeGrid = grid;
  }

  /** Push the player out of nearby trunks. Returns [x, z] push. */
  treeCollision(x, z, radius) {
    if (!this.treePositions) return [0, 0];
    const cell = this.treeCellSize;
    const gx = Math.floor(x / cell);
    const gz = Math.floor(z / cell);
    let pushX = 0;
    let pushZ = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.treeGrid.get(`${gx + dx},${gz + dz}`);
        if (!list) continue;
        for (const i of list) {
          const tx = this.treePositions[i * 3];
          const tz = this.treePositions[i * 3 + 2];
          const trunkR = this.treeParams[i * 4 + 1];
          const ddx = x - tx;
          const ddz = z - tz;
          const d2 = ddx * ddx + ddz * ddz;
          const min = radius + trunkR;
          if (d2 < min * min && d2 > 1e-8) {
            const d = Math.sqrt(d2);
            const strength = (min - d) / min;
            pushX += (ddx / d) * strength;
            pushZ += (ddz / d) * strength;
          }
        }
      }
    }
    return [pushX, pushZ];
  }

  // -------------------------------------------------------------------------
  // Draw
  // -------------------------------------------------------------------------
  drawGrass(gl) {
    if (this.grassCount === 0) return;
    gl.bindVertexArray(this.grassVAO);
    gl.drawElementsInstanced(
      gl.TRIANGLES, this.grassBase.indexCount, this.grassBase.indexType, 0, this.grassCount,
    );
  }

  drawBushes(gl) {
    if (this.bushCount === 0) return;
    gl.bindVertexArray(this.bushVAO);
    gl.drawElementsInstanced(
      gl.TRIANGLES, this.canopyBase.indexCount, this.canopyBase.indexType, 0, this.bushCount,
    );
  }

  drawTrunks(gl) {
    if (this.treeCount === 0) return;
    gl.bindVertexArray(this.trunkVAO);
    gl.drawElementsInstanced(
      gl.TRIANGLES, this.trunkBase.indexCount, this.trunkBase.indexType, 0, this.treeCount,
    );
  }

  drawCanopies(gl) {
    if (this.treeCount === 0) return;
    gl.bindVertexArray(this.canopyVAO);
    gl.drawElementsInstanced(
      gl.TRIANGLES, this.canopyBase.indexCount, this.canopyBase.indexType, 0, this.treeCount,
    );
  }

  get totalInstances() {
    return this.grassCount + this.bushCount + this.treeCount;
  }
}
