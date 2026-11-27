/**
 * WebGL2 helpers: context creation, shader compilation, programs, render
 * targets and a fullscreen triangle.
 */

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: true,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');

  const colorFloat = gl.getExtension('EXT_color_buffer_float');
  const floatLinear = gl.getExtension('OES_texture_float_linear');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAniso = aniso ? gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;

  return { gl, colorFloat, floatLinear, aniso, maxAniso };
}

export function compileShader(gl, type, source, label = 'shader') {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Failed to compile ${label}:\n${log}\n\n--- source ---\n${source}`);
  }
  return shader;
}

export class Program {
  constructor(gl, vsSource, fsSource, label = 'program') {
    this.gl = gl;
    this.label = label;
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource, `${label}.vert`);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource, `${label}.frag`);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Failed to link ${label}:\n${log}`);
    }
    this.program = program;
    this.uniforms = new Map();
    this.attributes = new Map();
  }

  use() {
    this.gl.useProgram(this.program);
    return this;
  }

  loc(name) {
    let loc = this.uniforms.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, loc);
    }
    return loc;
  }

  attr(name) {
    let loc = this.attributes.get(name);
    if (loc === undefined) {
      loc = this.gl.getAttribLocation(this.program, name);
      this.attributes.set(name, loc);
    }
    return loc;
  }

  setFloat(name, v) { this.gl.uniform1f(this.loc(name), v); return this; }
  setInt(name, v) { this.gl.uniform1i(this.loc(name), v); return this; }
  setVec2(name, x, y) { this.gl.uniform2f(this.loc(name), x, y); return this; }
  setVec3(name, x, y, z) { this.gl.uniform3f(this.loc(name), x, y, z); return this; }
  setVec4(name, x, y, z, w) { this.gl.uniform4f(this.loc(name), x, y, z, w); return this; }
  setMat4(name, m) { this.gl.uniformMatrix4fv(this.loc(name), false, m); return this; }
  setVec3Array(name, data) { this.gl.uniform3fv(this.loc(name), data); return this; }
  setFloatArray(name, data) { this.gl.uniform1fv(this.loc(name), data); return this; }

  setTexture(name, texture, unit = 0) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.loc(name), unit);
    return this;
  }

  dispose() {
    this.gl.deleteProgram(this.program);
  }
}

export function createFullscreenTriangle(gl) {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { vao, vbo };
}

export function createRenderTarget(gl, width, height, options = {}) {
  const {
    colorFormat = gl.RGBA16F,
    colorType = gl.HALF_FLOAT,
    depth = true,
    depthTexture = true,
    filter = gl.LINEAR,
    wrap = gl.CLAMP_TO_EDGE,
  } = options;

  width = Math.max(1, Math.floor(width));
  height = Math.max(1, Math.floor(height));

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

  const color = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, color);
  gl.texImage2D(gl.TEXTURE_2D, 0, colorFormat, width, height, 0, gl.RGBA, colorType, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);

  let depthTex = null;
  if (depth) {
    if (depthTexture) {
      depthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, width, height, 0,
        gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    } else {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      depthTex = rb;
    }
  }

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error(`Framebuffer incomplete (${status}) at ${width}x${height}`);
  }

  return { fbo, color, depth: depthTex, width, height };
}

export function deleteRenderTarget(gl, target) {
  if (!target) return;
  if (target.fbo) gl.deleteFramebuffer(target.fbo);
  if (target.color) gl.deleteTexture(target.color);
  if (target.depth) {
    if (target.depth instanceof WebGLTexture) gl.deleteTexture(target.depth);
    else gl.deleteRenderbuffer(target.depth);
  }
}

export function createTextureFromCanvas(gl, canvas, { mipmaps = true, aniso = 1 } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (mipmaps) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (aniso > 1) {
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (ext) {
        gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
      }
    }
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  return tex;
}
