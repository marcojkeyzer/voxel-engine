import { fromYawTranslation } from '../engine/math.js';

const TAU = Math.PI * 2;

function addBox(out, cx, cy, cz, sx, sy, sz, color, leg = 0) {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;

  const faces = [
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
  ];

  for (const face of faces) {
    const base = out.positions.length / 3;
    for (const [x, y, z] of face.v) {
      out.positions.push(cx + x, cy + y, cz + z);
      out.normals.push(face.n[0], face.n[1], face.n[2]);
      out.colors.push(color[0], color[1], color[2]);
      out.legs.push(leg);
    }
    out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function buildDeerMesh() {
  const out = { positions: [], normals: [], colors: [], legs: [], indices: [] };

  const body = [0.34, 0.22, 0.12];
  const dark = [0.22, 0.14, 0.075];
  const light = [0.56, 0.42, 0.25];
  const antler = [0.52, 0.46, 0.34];

  // Body
  addBox(out, 0, 1.02, 0.0, 0.62, 0.56, 1.45, body);
  // Chest / shoulder
  addBox(out, 0, 1.08, 0.52, 0.58, 0.52, 0.55, body);
  // Neck
  addBox(out, 0, 1.38, 0.82, 0.28, 0.62, 0.32, body);
  // Head
  addBox(out, 0, 1.68, 1.02, 0.34, 0.32, 0.56, light);
  // Snout
  addBox(out, 0, 1.62, 1.31, 0.22, 0.18, 0.22, dark);
  // Ears
  addBox(out, -0.22, 1.86, 0.96, 0.08, 0.18, 0.22, light);
  addBox(out, 0.22, 1.86, 0.96, 0.08, 0.18, 0.22, light);
  // Antlers
  addBox(out, -0.16, 2.04, 0.96, 0.06, 0.42, 0.06, antler);
  addBox(out, 0.16, 2.04, 0.96, 0.06, 0.42, 0.06, antler);
  addBox(out, -0.26, 2.22, 0.96, 0.28, 0.06, 0.06, antler);
  addBox(out, 0.26, 2.22, 0.96, 0.28, 0.06, 0.06, antler);
  // Tail
  addBox(out, 0, 1.12, -0.78, 0.12, 0.28, 0.12, light);

  // Legs. The shader rotates each around y=0.75.
  const legPositions = [
    [-0.26, 0.75, 0.46],
    [0.26, 0.75, 0.46],
    [-0.26, 0.75, -0.46],
    [0.26, 0.75, -0.46],
  ];
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = legPositions[i];
    addBox(out, x, y - 0.35, z, 0.13, 0.7, 0.13, dark, i + 1);
  }

  return {
    positions: new Float32Array(out.positions),
    normals: new Float32Array(out.normals),
    colors: new Float32Array(out.colors),
    legs: new Float32Array(out.legs),
    indices: new Uint16Array(out.indices),
    indexCount: out.indices.length,
  };
}

export class Entities {
  constructor(gl, terrain, foliage, settings, spawn) {
    this.gl = gl;
    this.terrain = terrain;
    this.foliage = foliage;
    this.settings = settings;

    this.mesh = buildDeerMesh();
    this.vao = this._createVAO();
    this.entities = [];
    this._spawn(spawn);

    this._tmpModel = new Float32Array(16);
    this._interactionPos = new Float32Array(8 * 3);
    this._interactionRadius = new Float32Array(8);
    this._interactionStrength = new Float32Array(8);
  }

  _createVAO() {
    const gl = this.gl;
    const mesh = this.mesh;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const pos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pos);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const norm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, norm);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const col = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, col);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.colors, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

    const leg = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, leg);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.legs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);

    const idx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    return vao;
  }

  _spawn(spawn) {
    const sea = this.terrain.seaLevel;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + 0.7;
      const r = 18 + i * 9;
      let x = spawn.x + Math.cos(a) * r;
      let z = spawn.z + Math.sin(a) * r;
      let h = this.terrain.heightAt(x, z);
      if (h < sea + 1.5) {
        x = spawn.x + Math.cos(a) * 6;
        z = spawn.z + Math.sin(a) * 6;
        h = this.terrain.heightAt(x, z);
      }
      this.entities.push({
        x,
        y: h,
        z,
        yaw: a + Math.PI,
        speed: 0,
        targetSpeed: 1.2 + Math.random() * 1.0,
        phase: Math.random() * TAU,
        state: 'wander',
        timer: 1 + Math.random() * 4,
        turn: 0,
        bob: 0,
      });
    }
  }

  update(dt, playerPos, time) {
    const sea = this.terrain.seaLevel;
    for (const e of this.entities) {
      const pdx = e.x - playerPos[0];
      const pdz = e.z - playerPos[2];
      const pdist = Math.hypot(pdx, pdz);

      e.timer -= dt;
      if (pdist < 30) {
        e.state = 'flee';
        e.targetSpeed = 4.2;
        e.turn = Math.atan2(pdx, pdz);
      } else if (e.timer <= 0) {
        e.state = 'wander';
        e.targetSpeed = 0.9 + Math.random() * 1.4;
        e.turn = Math.random() * TAU;
        e.timer = 2 + Math.random() * 5;
      }

      // Smoothly steer toward the chosen direction.
      let diff = e.turn - e.yaw;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      e.yaw += diff * Math.min(1, dt * 2.2);

      const speedTarget = e.state === 'flee' ? e.targetSpeed : e.targetSpeed;
      e.speed += (speedTarget - e.speed) * Math.min(1, dt * 2.0);

      const fx = Math.sin(e.yaw);
      const fz = Math.cos(e.yaw);
      let nx = e.x + fx * e.speed * dt;
      let nz = e.z + fz * e.speed * dt;

      const h = this.terrain.heightAt(nx, nz);
      const slope = this.terrain.slopeAt(nx, nz);
      if (h < sea + 0.7 || slope > 0.75) {
        // Turn away from bad terrain.
        e.turn += (Math.random() > 0.5 ? 1 : -1) * 1.4;
        e.speed *= 0.4;
        nx = e.x;
        nz = e.z;
      }

      const [pushX, pushZ] = this.foliage.treeCollision(nx, nz, 0.55);
      nx += pushX * 0.7;
      nz += pushZ * 0.7;

      const limit = this.terrain.worldSize * 0.48;
      nx = Math.max(-limit, Math.min(limit, nx));
      nz = Math.max(-limit, Math.min(limit, nz));

      e.x = nx;
      e.z = nz;
      e.y = this.terrain.heightAt(nx, nz);
      e.bob = Math.sin(time * (5.5 + e.speed * 1.2) + e.phase) * 0.035 * Math.min(1, e.speed);
    }
  }

  getInteractions() {
    const n = Math.min(8, this.entities.length);
    for (let i = 0; i < n; i++) {
      const e = this.entities[i];
      this._interactionPos[i * 3] = e.x;
      this._interactionPos[i * 3 + 1] = e.y;
      this._interactionPos[i * 3 + 2] = e.z;
      this._interactionRadius[i] = 1.15;
      this._interactionStrength[i] = 0.75;
    }
    return {
      count: n,
      positions: this._interactionPos,
      radii: this._interactionRadius,
      strengths: this._interactionStrength,
    };
  }

  getModelMatrix(entity, out = this._tmpModel) {
    return fromYawTranslation(out, entity.x, entity.y + entity.bob, entity.z, entity.yaw);
  }

  draw(gl, program, setUniforms) {
    gl.bindVertexArray(this.vao);
    for (const e of this.entities) {
      const model = this.getModelMatrix(e);
      setUniforms(program, model, e);
      gl.drawElements(gl.TRIANGLES, this.mesh.indexCount, gl.UNSIGNED_SHORT, 0);
    }
  }
}
