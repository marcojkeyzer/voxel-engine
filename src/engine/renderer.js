import {
  createRenderTarget,
  deleteRenderTarget,
  createFullscreenTriangle,
  Program,
} from './gl.js';
import { loadShaderSource } from './shaderLoader.js';
import { createFoliageTextures } from '../world/textures.js';
import {
  perspective,
  lookAt,
  multiply,
  invert,
  normalize3,
  smoothstep,
  mix3,
} from './math.js';

const SHADER_BASE = new URL('../shaders/', import.meta.url);

export class Renderer {
  constructor(canvas, gl, colorFloat, settings) {
    this.canvas = canvas;
    this.gl = gl;
    this.colorFloat = colorFloat;
    this.settings = settings;

    this.width = 1;
    this.height = 1;
    this.renderWidth = 1;
    this.renderHeight = 1;

    this.hdr = null;
    this.bloomA = null;
    this.bloomB = null;
    this.fullscreen = null;
    this.textures = null;
    this.programs = {};

    this.view = new Float32Array(16);
    this.proj = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);

    this.near = 0.1;
    this.far = 20000;
    this.sun = {
      dir: [0.4, 0.6, 0.2],
      color: [1, 1, 1],
      intensity: 1,
      ambient: [0.2, 0.3, 0.5],
    };
    this.frame = {
      time: 0,
      dt: 0,
      camPos: [0, 0, 0],
      windDir: [0.8, 0, 0.6],
      entityInteractions: null,
    };
  }

  async init() {
    const names = [
      ['terrain', 'terrain.vert', 'terrain.frag'],
      ['sky', 'sky.vert', 'sky.frag'],
      ['grass', 'grass.vert', 'grass.frag'],
      ['trunk', 'trunk.vert', 'trunk.frag'],
      ['canopy', 'canopy.vert', 'canopy.frag'],
      ['entity', 'entity.vert', 'entity.frag'],
      ['bright', 'fullscreen.vert', 'bright.frag'],
      ['blur', 'fullscreen.vert', 'blur.frag'],
      ['composite', 'fullscreen.vert', 'composite.frag'],
    ];

    const sources = await Promise.all(
      names.map(async ([key, vs, fs]) => {
        const [vsSrc, fsSrc] = await Promise.all([
          loadShaderSource(new URL(vs, SHADER_BASE)),
          loadShaderSource(new URL(fs, SHADER_BASE)),
        ]);
        return [key, vsSrc, fsSrc];
      }),
    );

    for (const [key, vsSrc, fsSrc] of sources) {
      this.programs[key] = new Program(this.gl, vsSrc, fsSrc, key);
    }

    this.fullscreen = createFullscreenTriangle(this.gl);
    this.textures = createFoliageTextures(this.gl, this.gl.getExtension('EXT_texture_filter_anisotropic') ? 4 : 1);
    this._createTargets();
  }

  _createTargets() {
    const gl = this.gl;
    this._deleteTargets();
    const format = this.colorFloat ? gl.RGBA16F : gl.RGBA8;
    const type = this.colorFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    this.hdr = createRenderTarget(gl, this.renderWidth, this.renderHeight, {
      colorFormat: format,
      colorType: type,
      depth: true,
      depthTexture: false,
    });

    const bw = Math.max(1, Math.floor(this.renderWidth / 2));
    const bh = Math.max(1, Math.floor(this.renderHeight / 2));
    this.bloomA = createRenderTarget(gl, bw, bh, {
      colorFormat: format,
      colorType: type,
      depth: false,
    });
    this.bloomB = createRenderTarget(gl, bw, bh, {
      colorFormat: format,
      colorType: type,
      depth: false,
    });
  }

  _deleteTargets() {
    const gl = this.gl;
    if (this.hdr) deleteRenderTarget(gl, this.hdr);
    if (this.bloomA) deleteRenderTarget(gl, this.bloomA);
    if (this.bloomB) deleteRenderTarget(gl, this.bloomB);
    this.hdr = this.bloomA = this.bloomB = null;
  }

  resize(cssWidth, cssHeight, dpr) {
    const gl = this.gl;
    const w = Math.max(1, Math.floor(cssWidth * dpr));
    const h = Math.max(1, Math.floor(cssHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = w;
    this.height = h;

    const scale = Math.max(0.35, Math.min(1.5, this.settings.renderScale ?? 1));
    const rw = Math.max(1, Math.floor(w * scale));
    const rh = Math.max(1, Math.floor(h * scale));
    if (rw !== this.renderWidth || rh !== this.renderHeight || !this.hdr) {
      this.renderWidth = rw;
      this.renderHeight = rh;
      this._createTargets();
    }
    gl.viewport(0, 0, w, h);
  }

  _computeSun() {
    const s = this.settings;
    const tod = s.timeOfDay ?? 10.5;
    const angle = ((tod - 6) / 12) * Math.PI;
    const elev = Math.sin(angle) * 1.18;
    const azim = (tod / 24) * Math.PI * 2 + 0.65;
    const dir = normalize3([
      Math.cos(azim) * Math.cos(elev),
      Math.sin(elev),
      Math.sin(azim) * Math.cos(elev),
    ]);
    const day = smoothstep(-0.12, 0.28, dir[1]);
    const warm = [1.0, 0.34, 0.10];
    const white = [1.0, 0.96, 0.88];
    const color = mix3(warm, white, smoothstep(0.0, 0.42, dir[1]));
    const intensity = (s.sunIntensity ?? 1.0) * (0.12 + 0.88 * day);
    const ambient = mix3([0.018, 0.028, 0.075], [0.34, 0.48, 0.78], day);
    const ambScale = 0.42 + 0.58 * day;
    this.sun.dir = dir;
    this.sun.color = color;
    this.sun.intensity = intensity;
    this.sun.ambient = [ambient[0] * ambScale, ambient[1] * ambScale, ambient[2] * ambScale];
  }

  _setFrameUniforms(program) {
    const f = this.frame;
    const s = this.settings;
    const sun = this.sun;
    const ent = f.entityInteractions;

    program.setFloat('uNear', this.near);
    program.setFloat('uFar', this.far);
    program.setFloat('uTime', f.time);
    program.setVec3('uCamPos', f.camPos[0], f.camPos[1], f.camPos[2]);
    program.setVec3('uSunDir', sun.dir[0], sun.dir[1], sun.dir[2]);
    program.setVec3('uSunColor', sun.color[0], sun.color[1], sun.color[2]);
    program.setFloat('uSunIntensity', sun.intensity);
    program.setVec3('uSkyAmbient', sun.ambient[0], sun.ambient[1], sun.ambient[2]);
    program.setFloat('uFogDensity', s.fogDensity ?? 0.00012);
    program.setFloat('uCloudCover', s.cloudCover ?? 0.55);
    program.setFloat('uCloudSpeed', 0.7 + (s.windSpeed ?? 1) * 0.35);

    program.setVec3('uWindDir', f.windDir[0], f.windDir[1], f.windDir[2]);
    program.setFloat('uWindStrength', s.windStrength ?? 0.35);
    program.setFloat('uWindSpeed', s.windSpeed ?? 1);
    program.setFloat('uGustiness', s.gustiness ?? 1);

    program.setVec3('uPlayerPos', f.playerPos[0], f.playerPos[1], f.playerPos[2]);
    program.setVec3('uPlayerVel', f.playerVel[0], f.playerVel[1], f.playerVel[2]);
    program.setFloat('uPlayerRadius', 0.55);
    program.setFloat('uPlayerStrength', 1.0);

    if (ent) {
      program.setVec3Array('uEntityPos', ent.positions);
      program.setFloatArray('uEntityRadius', ent.radii);
      program.setFloatArray('uEntityStrength', ent.strengths);
      program.setInt('uEntityCount', ent.count);
    }
  }

  render(scene, time, dt) {
    const gl = this.gl;
    const s = this.settings;
    const terrain = scene.terrain;
    const foliage = scene.foliage;
    const entities = scene.entities;
    const player = scene.player;

    this._computeSun();
    const eye = player.eyePosition;
    const forward = player.forward;
    const target = [eye[0] + forward[0], eye[1] + forward[1], eye[2] + forward[2]];
    lookAt(this.view, eye, target, [0, 1, 0]);
    const aspect = this.width / Math.max(1, this.height);
    perspective(this.proj, ((s.fov ?? 70) * Math.PI) / 180, aspect, this.near, this.far);
    multiply(this.viewProj, this.proj, this.view);
    invert(this.invViewProj, this.viewProj);

    const interactions = entities.getInteractions();
    this.frame = {
      time,
      dt,
      camPos: eye,
      playerPos: player.position,
      playerVel: player.velocity,
      windDir: [Math.cos(s.windDirection ?? 0.94), 0, Math.sin(s.windDirection ?? 0.94)],
      entityInteractions: interactions,
    };

    const pixelAngle = (2 * Math.tan(((s.fov ?? 70) * Math.PI) / 360)) / this.renderHeight;

    // 1. terrain -----------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fbo);
    gl.viewport(0, 0, this.renderWidth, this.renderHeight);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    const terrainP = this.programs.terrain;
    terrainP.use();
    this._setFrameUniforms(terrainP);
    terrainP.setMat4('uInvViewProj', this.invViewProj);
    terrainP.setVec2('uResolution', this.renderWidth, this.renderHeight);
    terrainP.setFloat('uWorldSize', terrain.worldSize);
    terrainP.setFloat('uHeightSize', terrain.heightSize);
    terrainP.setFloat('uSeaLevel', terrain.seaLevel);
    terrainP.setFloat('uVoxelSize', s.voxelSize ?? 0.5);
    terrainP.setFloat('uMaxDist', s.viewDistance ?? 12000);
    terrainP.setFloat('uPixelAngle', pixelAngle);
    terrainP.setFloat('uMaxTerrainHeight', terrain.maxHeight);
    terrainP.setFloat('uMinTerrainHeight', terrain.minHeight);
    terrainP.setInt('uShadows', s.shadows ? 1 : 0);
    terrainP.setTexture('uHeight', terrain.heightTexture, 0);
    terrainP.setTexture('uHeightMax', terrain.maxTexture, 1);
    gl.bindVertexArray(this.fullscreen.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. sky ---------------------------------------------------------------------
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    const skyP = this.programs.sky;
    skyP.use();
    this._setFrameUniforms(skyP);
    skyP.setMat4('uInvViewProj', this.invViewProj);
    skyP.setVec2('uResolution', this.renderWidth, this.renderHeight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3. foliage -----------------------------------------------------------------
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.DEPTH_TEST);

    const trunkP = this.programs.trunk;
    trunkP.use();
    this._setFrameUniforms(trunkP);
    trunkP.setMat4('uViewProj', this.viewProj);
    trunkP.setTexture('uBark', this.textures.barkTexture, 0);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    foliage.drawTrunks(gl);

    const entityP = this.programs.entity;
    entityP.use();
    this._setFrameUniforms(entityP);
    entityP.setMat4('uViewProj', this.viewProj);
    entities.draw(gl, entityP, (program, model, e) => {
      program.setMat4('uModel', model);
      program.setFloat('uSpeed', Math.min(1, e.speed / 4.2));
      program.setFloat('uPhase', e.phase);
    });

    const canopyP = this.programs.canopy;
    canopyP.use();
    this._setFrameUniforms(canopyP);
    canopyP.setMat4('uViewProj', this.viewProj);
    canopyP.setTexture('uLeaf', this.textures.leafTexture, 0);
    gl.disable(gl.CULL_FACE);
    foliage.drawCanopies(gl);
    foliage.drawBushes(gl);

    const grassP = this.programs.grass;
    grassP.use();
    this._setFrameUniforms(grassP);
    grassP.setMat4('uViewProj', this.viewProj);
    grassP.setFloat('uFadeStart', 92);
    grassP.setFloat('uFadeEnd', 108);
    foliage.drawGrass(gl);

    gl.bindVertexArray(null);

    // 4. bloom -------------------------------------------------------------------
    const useBloom = s.bloom !== false && this.bloomA && this.bloomB;
    if (useBloom) {
      const brightP = this.programs.bright;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.viewport(0, 0, this.bloomA.width, this.bloomA.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      brightP.use();
      brightP.setFloat('uNear', this.near);
      brightP.setFloat('uFar', this.far);
      brightP.setTexture('uHDR', this.hdr.color, 0);
      brightP.setVec2('uTexel', 1 / this.renderWidth, 1 / this.renderHeight);
      brightP.setFloat('uThreshold', 1.15);
      gl.bindVertexArray(this.fullscreen.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const blurP = this.programs.blur;
      blurP.use();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
      gl.viewport(0, 0, this.bloomB.width, this.bloomB.height);
      blurP.setTexture('uTexture', this.bloomA.color, 0);
      blurP.setVec2('uTexel', 1 / this.bloomA.width, 1 / this.bloomA.height);
      blurP.setVec2('uDirection', 1, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      blurP.setTexture('uTexture', this.bloomB.color, 0);
      blurP.setVec2('uDirection', 0, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 5. composite ---------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    const compP = this.programs.composite;
    compP.use();
    compP.setFloat('uNear', this.near);
    compP.setFloat('uFar', this.far);
    compP.setTexture('uHDR', this.hdr.color, 0);
    compP.setTexture('uBloom', useBloom ? this.bloomA.color : this.hdr.color, 1);
    compP.setVec2('uTexel', 1 / this.renderWidth, 1 / this.renderHeight);
    compP.setVec2('uResolution', this.width, this.height);
    compP.setFloat('uExposure', s.exposure ?? 1);
    compP.setFloat('uBloomStrength', useBloom ? 0.55 : 0);
    compP.setFloat('uTime', time);
    compP.setFloat('uVignette', 0.55);
    compP.setFloat('uSaturation', 1.04);
    compP.setFloat('uContrast', 1.02);
    gl.bindVertexArray(this.fullscreen.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  dispose() {
    this._deleteTargets();
    if (this.fullscreen) {
      this.gl.deleteVertexArray(this.fullscreen.vao);
      this.gl.deleteBuffer(this.fullscreen.vbo);
    }
    for (const p of Object.values(this.programs)) p.dispose();
  }
}
