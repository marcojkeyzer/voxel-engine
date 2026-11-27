#include "render.h"
#include <math.h>

#define PAGE_VERTS 4225
#define MAX_PASS_NODES 16384

static GLuint make_tex_2d(int w, int h, GLenum internal, GLenum fmt, GLenum type, GLenum filter) {
  GLuint t = 0;
  glGenTextures(1, &t);
  glBindTexture(GL_TEXTURE_2D, t);
  glTexImage2D(GL_TEXTURE_2D, 0, (GLint)internal, w, h, 0, fmt, type, NULL);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, (GLint)filter);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, (GLint)filter);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  return t;
}

static void fs_tri(void) { glDrawArrays(GL_TRIANGLES, 0, 3); }

/* Build the four cascade matrices from the camera frustum. */
void vs_renderer_setup_cascades(vs_scene_ubo* s, float near_plane, float far_plane) {
  float lambda = 0.72f;
  float splits[VS_CASCADES];
  for (int i = 0; i < VS_CASCADES; i++) {
    float f = (float)(i + 1) / (float)VS_CASCADES;
    float logf = near_plane * powf(far_plane / near_plane, f);
    float uni = near_plane + (far_plane - near_plane) * f;
    splits[i] = logf * lambda + uni * (1.0f - lambda);
  }
  s->cascade_splits = v4(splits[0], splits[1], splits[2], splits[3]);

  vec3 L = v3norm(v3(s->sun_dir.x, s->sun_dir.y, s->sun_dir.z));
  vec3 up = fabsf(L.y) > 0.95f ? v3(1, 0, 0) : v3(0, 1, 0);
  vec3 fwd = v3(-s->view.m[2], -s->view.m[6], -s->view.m[10]);
  vec3 eye = v3(s->cam_pos.x, s->cam_pos.y, s->cam_pos.z);
  float tanY = 1.0f / s->proj.m[5];

  float prev = near_plane;
  for (int c = 0; c < VS_CASCADES; c++) {
    float zn = prev, zf = splits[c];
    prev = zf;
    vec3 cen = v3add(eye, v3scale(fwd, (zn + zf) * 0.5f));
    float half = (zf - zn) * 0.5f;
    float radius = sqrtf(half * half + ((zf + zn) * 0.5f * tanY) * ((zf + zn) * 0.5f * tanY) * 2.0f) * 1.12f + 12.0f;

    vec3 light_dir = v3neg(L);
    vec3 lpos = v3sub(cen, v3scale(light_dir, radius * 2.0f));
    mat4 lview = m4_look_at(lpos, cen, up);
    mat4 lproj = m4_identity();
    {
      float l = -radius, rr = radius, b = -radius, t = radius;
      float nn = 0.0f, ff = radius * 4.0f;
      lproj.m[0] = 2.0f / (rr - l);
      lproj.m[5] = 2.0f / (t - b);
      lproj.m[10] = -2.0f / (ff - nn);
      lproj.m[12] = -(rr + l) / (rr - l);
      lproj.m[13] = -(t + b) / (t - b);
      lproj.m[14] = -(ff + nn) / (ff - nn);
      lproj.m[15] = 1.0f;
    }
    mat4 m = m4_mul(lproj, lview);
    /* Snap to the texel grid to stop shadow shimmering while moving. */
    float texel = (2.0f * radius) / (float)VS_SHADOW_SIZE;
    vec3 origin = m4_mul_point(m, v3(0, 0, 0));
    vec3 snapped = v3(floorf(origin.x / texel) * texel, floorf(origin.y / texel) * texel, origin.z);
    vec3 delta = v3sub(snapped, origin);
    m.m[12] += delta.x;
    m.m[13] += delta.y;
    s->shadow_mat[c] = m;
    s->cascade_scale[c] = v4(radius, 1.0f / (2.0f * radius), 0, 0);
  }
}

void vs_renderer_init(vs_renderer* r, int w, int h, const vs_terrain* t) {
  memset(r, 0, sizeof(*r));
  r->width = w;
  r->height = h;
  r->shadow_size = VS_SHADOW_SIZE;

  glGenVertexArrays(1, &r->vao_empty);
  glBindVertexArray(r->vao_empty);

  r->g_albedo = make_tex_2d(w, h, GL_RGBA8, GL_RGBA, GL_UNSIGNED_BYTE, GL_NEAREST);
  r->g_normal = make_tex_2d(w, h, GL_RGBA8, GL_RGBA, GL_UNSIGNED_BYTE, GL_NEAREST);
  r->g_depth = make_tex_2d(w, h, GL_DEPTH_COMPONENT32F, GL_DEPTH_COMPONENT, GL_FLOAT, GL_NEAREST);
  r->gbuf_fbo = vs_fbo();
  glBindFramebuffer(GL_FRAMEBUFFER, r->gbuf_fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, r->g_albedo, 0);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT1, GL_TEXTURE_2D, r->g_normal, 0);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, r->g_depth, 0);
  GLenum bufs[2] = { GL_COLOR_ATTACHMENT0, GL_COLOR_ATTACHMENT1 };
  glDrawBuffers(2, bufs);

  r->hdr_tex = make_tex_2d(w, h, GL_RGBA16F, GL_RGBA, GL_FLOAT, GL_LINEAR);
  r->hdr_fbo = vs_fbo();
  glBindFramebuffer(GL_FRAMEBUFFER, r->hdr_fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, r->hdr_tex, 0);

  for (int i = 0; i < 2; i++) {
    r->bloom_tex[i] = make_tex_2d(w / 2, h / 2, GL_RGBA16F, GL_RGBA, GL_FLOAT, GL_LINEAR);
    r->bloom_fbo[i] = vs_fbo();
    glBindFramebuffer(GL_FRAMEBUFFER, r->bloom_fbo[i]);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, r->bloom_tex[i], 0);
  }

  glGenTextures(1, &r->shadow_tex);
  glBindTexture(GL_TEXTURE_2D_ARRAY, r->shadow_tex);
  glTexImage3D(GL_TEXTURE_2D_ARRAY, 0, GL_DEPTH_COMPONENT32F, r->shadow_size, r->shadow_size,
               VS_CASCADES, 0, GL_DEPTH_COMPONENT, GL_FLOAT, NULL);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_COMPARE_MODE, GL_COMPARE_REF_TO_TEXTURE);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_COMPARE_FUNC, GL_LEQUAL);
  r->shadow_fbo = vs_fbo();
  glBindFramebuffer(GL_FRAMEBUFFER, r->shadow_fbo);
  glFramebufferTextureLayer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, r->shadow_tex, 0, 0);
  glDrawBuffer(GL_NONE);
  glReadBuffer(GL_NONE);

  r->final_tex = make_tex_2d(w, h, GL_RGBA8, GL_RGBA, GL_UNSIGNED_BYTE, GL_LINEAR);
  r->final_depth = make_tex_2d(w, h, GL_DEPTH_COMPONENT32F, GL_DEPTH_COMPONENT, GL_FLOAT, GL_NEAREST);
  r->final_fbo = vs_fbo();
  glBindFramebuffer(GL_FRAMEBUFFER, r->final_fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, r->final_tex, 0);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, r->final_depth, 0);

  r->prog_terrain_build = vs_compute_program("native/shaders/terrain_build.comp", NULL);
  r->prog_terrain = vs_shader_program("native/shaders/terrain.vert", "native/shaders/terrain.frag", NULL);
  r->prog_shadow = vs_shader_program("native/shaders/terrain.vert", "native/shaders/empty.frag", NULL);
  r->prog_lighting = vs_shader_program("native/shaders/fullscreen.vert", "native/shaders/lighting.frag", NULL);
  r->prog_bright = vs_shader_program("native/shaders/fullscreen.vert", "native/shaders/bright.frag", NULL);
  r->prog_blur = vs_shader_program("native/shaders/fullscreen.vert", "native/shaders/blur.frag", NULL);
  r->prog_composite = vs_shader_program("native/shaders/fullscreen.vert", "native/shaders/composite.frag", NULL);

  glGenBuffers(1, &r->scene_ubo);
  glBindBuffer(GL_UNIFORM_BUFFER, r->scene_ubo);
  glBufferData(GL_UNIFORM_BUFFER, sizeof(vs_scene_ubo), NULL, GL_DYNAMIC_DRAW);
  glBindBufferBase(GL_UNIFORM_BUFFER, 0, r->scene_ubo);

  glGenBuffers(1, &r->perm_ubo);
  glBindBuffer(GL_UNIFORM_BUFFER, r->perm_ubo);
  glBufferData(GL_UNIFORM_BUFFER, 512 * 4, NULL, GL_DYNAMIC_DRAW);
  glBindBufferBase(GL_UNIFORM_BUFFER, 1, r->perm_ubo);

  glGenBuffers(1, &r->terrain_ubo);
  glBindBuffer(GL_UNIFORM_BUFFER, r->terrain_ubo);
  glBufferData(GL_UNIFORM_BUFFER, 64, NULL, GL_DYNAMIC_DRAW);
  glBindBufferBase(GL_UNIFORM_BUFFER, 2, r->terrain_ubo);

  size_t pool_bytes = (size_t)t->page_cap * PAGE_VERTS * sizeof(float);
  glGenBuffers(1, &r->terrain_pool_buf);
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, r->terrain_pool_buf);
  glBufferData(GL_SHADER_STORAGE_BUFFER, (GLsizeiptr)pool_bytes, NULL, GL_DYNAMIC_COPY);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 3, r->terrain_pool_buf);

  vs_forest_init(&r->forest, t->cfg.seed);

  glGenBuffers(1, &r->terrain_build_buf);
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, r->terrain_build_buf);
  glBufferData(GL_SHADER_STORAGE_BUFFER, sizeof(vs_build_req) * MAX_PASS_NODES, NULL, GL_DYNAMIC_DRAW);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 5, r->terrain_build_buf);

  for (int i = 0; i < 1 + VS_CASCADES; i++) {
    glGenBuffers(1, &r->terrain_cmd_buf[i]);
    glBindBuffer(GL_DRAW_INDIRECT_BUFFER, r->terrain_cmd_buf[i]);
    glBufferData(GL_DRAW_INDIRECT_BUFFER, sizeof(vs_draw_cmd) * MAX_PASS_NODES, NULL, GL_DYNAMIC_DRAW);
    glGenBuffers(1, &r->terrain_rec_buf[i]);
    glBindBuffer(GL_SHADER_STORAGE_BUFFER, r->terrain_rec_buf[i]);
    glBufferData(GL_SHADER_STORAGE_BUFFER, sizeof(vs_node_rec) * MAX_PASS_NODES, NULL, GL_DYNAMIC_DRAW);
    r->pass_count[i] = 0;
  }

  {
    static uint16_t idx[VS_TERRAIN_INDICES];
    int k = 0;
    for (int z = 0; z < VS_TERRAIN_GRID; z++) {
      for (int x = 0; x < VS_TERRAIN_GRID; x++) {
        uint16_t a = (uint16_t)(z * VS_TERRAIN_VERTS + x);
        uint16_t b = (uint16_t)(a + 1);
        uint16_t c = (uint16_t)(a + VS_TERRAIN_VERTS);
        uint16_t d = (uint16_t)(c + 1);
        idx[k++] = a; idx[k++] = c; idx[k++] = b;
        idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    }
    glGenBuffers(1, &r->terrain_index_buf);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, r->terrain_index_buf);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, sizeof(idx), idx, GL_STATIC_DRAW);
    r->terrain_index_count = VS_TERRAIN_INDICES;
  }
}

void vs_renderer_resize(vs_renderer* r, int w, int h) {
  if (w == r->width && h == r->height) return;
  r->width = w; r->height = h;
  glBindTexture(GL_TEXTURE_2D, r->g_albedo);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
  glBindTexture(GL_TEXTURE_2D, r->g_normal);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
  glBindTexture(GL_TEXTURE_2D, r->g_depth);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_DEPTH_COMPONENT32F, w, h, 0, GL_DEPTH_COMPONENT, GL_FLOAT, NULL);
  glBindTexture(GL_TEXTURE_2D, r->hdr_tex);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA16F, w, h, 0, GL_RGBA, GL_FLOAT, NULL);
  for (int i = 0; i < 2; i++) {
    glBindTexture(GL_TEXTURE_2D, r->bloom_tex[i]);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA16F, w / 2, h / 2, 0, GL_RGBA, GL_FLOAT, NULL);
  }
  glBindTexture(GL_TEXTURE_2D, r->final_tex);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
  glBindTexture(GL_TEXTURE_2D, r->final_depth);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_DEPTH_COMPONENT32F, w, h, 0, GL_DEPTH_COMPONENT, GL_FLOAT, NULL);
}

void vs_renderer_shutdown(vs_renderer* r) { (void)r; }

void vs_renderer_upload_scene(vs_renderer* r, const vs_scene_ubo* s) {
  glBindBuffer(GL_UNIFORM_BUFFER, r->scene_ubo);
  glBufferSubData(GL_UNIFORM_BUFFER, 0, sizeof(vs_scene_ubo), s);
}

void vs_renderer_upload_perm(vs_renderer* r, const vs_noise* n, const vs_terrain_cfg* cfg) {
  uint32_t perm[512];
  for (int i = 0; i < 512; i++) perm[i] = n->perm[i];
  glBindBuffer(GL_UNIFORM_BUFFER, r->perm_ubo);
  glBufferSubData(GL_UNIFORM_BUFFER, 0, sizeof(perm), perm);
  vec4 tp[2];
  tp[0] = v4(cfg->voxel_quant, 0.0f, cfg->lod_scale, 0.0f);
  tp[1] = v4(120.0f, 1350.0f, 0.5f, 2.4f);
  glBindBuffer(GL_UNIFORM_BUFFER, r->terrain_ubo);
  glBufferSubData(GL_UNIFORM_BUFFER, 0, sizeof(tp), tp);
}

void vs_renderer_build_terrain(vs_renderer* r, const vs_build_req* reqs, int count) {
  if (count <= 0) return;
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, r->terrain_build_buf);
  glBufferSubData(GL_SHADER_STORAGE_BUFFER, 0, sizeof(vs_build_req) * count, reqs);
  glUseProgram(r->prog_terrain_build);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 5, r->terrain_build_buf);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 3, r->terrain_pool_buf);
  glUniform1ui(glGetUniformLocation(r->prog_terrain_build, "uBuildCount"), (GLuint)count);
  glDispatchCompute((GLuint)((count * PAGE_VERTS + 63) / 64), 1, 1);
  glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT | GL_VERTEX_ATTRIB_ARRAY_BARRIER_BIT | GL_TEXTURE_FETCH_BARRIER_BIT);
}

void vs_renderer_draw_terrain(vs_renderer* r, const vs_terrain* t, int pass, const vs_frustum* f) {
  int idx = pass + 1;
  static vs_node_rec recs[MAX_PASS_NODES];
  static vs_draw_cmd cmds[MAX_PASS_NODES];
  int n = 0;
  for (int i = 0; i < t->node_count; i++) {
    const vs_tnode* nd = &t->nodes[i];
    if (nd->page == 0xFFFFFFFFu) continue;
    if (f && !vs_frustum_box_test(f, nd->origin.x, nd->origin.z, nd->size)) continue;
    if (n >= MAX_PASS_NODES) break;
    recs[n].origin_size = v4(nd->origin.x, nd->origin.z, nd->size, (float)nd->lod);
    recs[n].params = v4(nd->s0, nd->s1, (float)nd->page, nd->spacing);
    recs[n].bounds = v4(-600.0f, 3000.0f, nd->dist, 0.0f);
    cmds[n].count = VS_TERRAIN_INDICES;
    cmds[n].instance_count = 1;
    cmds[n].first_index = 0;
    cmds[n].base_vertex = 0;
    cmds[n].base_instance = 0;
    n++;
  }
  r->pass_count[idx] = n;
  if (n <= 0) return;
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, r->terrain_rec_buf[idx]);
  glBufferSubData(GL_SHADER_STORAGE_BUFFER, 0, sizeof(vs_node_rec) * n, recs);
  glBindBuffer(GL_DRAW_INDIRECT_BUFFER, r->terrain_cmd_buf[idx]);
  glBufferSubData(GL_DRAW_INDIRECT_BUFFER, 0, sizeof(vs_draw_cmd) * n, cmds);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 4, r->terrain_rec_buf[idx]);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 3, r->terrain_pool_buf);
  glBindVertexArray(r->vao_empty);
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, r->terrain_index_buf);
  glMultiDrawElementsIndirect(GL_TRIANGLES, GL_UNSIGNED_SHORT, NULL, n, 0);
}

void vs_renderer_frame(vs_renderer* r, const vs_terrain* t, vs_scene_ubo* s,
                       float near_plane, float far_plane, float fov_y) {
  (void)fov_y; (void)near_plane; (void)far_plane;
  vs_renderer_upload_scene(r, s);

  /* ------------------------------------------------------- shadow cascades */
  glEnable(GL_DEPTH_TEST);
  glDepthFunc(GL_LEQUAL);
  glDepthMask(GL_TRUE);
  glDisable(GL_CULL_FACE);
  glEnable(GL_CULL_FACE);
  glCullFace(GL_BACK);
  glFrontFace(GL_CCW);

  glUseProgram(r->prog_shadow);
  glUniform1i(glGetUniformLocation(r->prog_shadow, "uShadowPass"), 0);
  for (int c = 0; c < VS_CASCADES; c++) {
    glBindFramebuffer(GL_FRAMEBUFFER, r->shadow_fbo);
    glFramebufferTextureLayer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, r->shadow_tex, 0, c);
    glViewport(0, 0, r->shadow_size, r->shadow_size);
    glClear(GL_DEPTH_BUFFER_BIT);
    glUniform1i(glGetUniformLocation(r->prog_shadow, "uShadowPass"), c);
    vs_frustum lf;
    vs_frustum_from_matrix(&lf, s->shadow_mat[c], v3(s->cam_pos.x, s->cam_pos.y, s->cam_pos.z));
    vs_renderer_draw_terrain(r, t, c, &lf);
  }

  /* --------------------------------------------------------------- G-buffer */
  glBindFramebuffer(GL_FRAMEBUFFER, r->gbuf_fbo);
  glViewport(0, 0, r->width, r->height);
  glClearColor(0.0f, 0.0f, 0.0f, 0.0f);
  glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
  glUseProgram(r->prog_terrain);
  glUniform1i(glGetUniformLocation(r->prog_terrain, "uShadowPass"), -1);
  vs_renderer_draw_terrain(r, t, -1, NULL);

  /* Solid-geometry vegetation and ground cover (no billboards). */
  glEnable(GL_CULL_FACE);
  glCullFace(GL_BACK);
  vs_forest_draw(&r->forest);

  /* -------------------------------------------------------------- lighting */
  glBindFramebuffer(GL_FRAMEBUFFER, r->hdr_fbo);
  glViewport(0, 0, r->width, r->height);
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glUseProgram(r->prog_lighting);
  glActiveTexture(GL_TEXTURE0);
  glBindTexture(GL_TEXTURE_2D, r->g_albedo);
  glUniform1i(glGetUniformLocation(r->prog_lighting, "gAlbedo"), 0);
  glActiveTexture(GL_TEXTURE1);
  glBindTexture(GL_TEXTURE_2D, r->g_normal);
  glUniform1i(glGetUniformLocation(r->prog_lighting, "gNormal"), 1);
  glActiveTexture(GL_TEXTURE2);
  glBindTexture(GL_TEXTURE_2D, r->g_depth);
  glUniform1i(glGetUniformLocation(r->prog_lighting, "gDepth"), 2);
  glActiveTexture(GL_TEXTURE3);
  glBindTexture(GL_TEXTURE_2D_ARRAY, r->shadow_tex);
  glUniform1i(glGetUniformLocation(r->prog_lighting, "uShadow"), 3);
  glBindVertexArray(r->vao_empty);
  fs_tri();

  /* ----------------------------------------------------------------- bloom */
  glBindFramebuffer(GL_FRAMEBUFFER, r->bloom_fbo[0]);
  glViewport(0, 0, r->width / 2, r->height / 2);
  glUseProgram(r->prog_bright);
  glActiveTexture(GL_TEXTURE0);
  glBindTexture(GL_TEXTURE_2D, r->hdr_tex);
  glUniform1i(glGetUniformLocation(r->prog_bright, "uHDR"), 0);
  glUniform1f(glGetUniformLocation(r->prog_bright, "uThreshold"), 1.1f);
  glUniform2f(glGetUniformLocation(r->prog_bright, "uTexel"), 1.0f / (float)r->width, 1.0f / (float)r->height);
  fs_tri();

  glUseProgram(r->prog_blur);
  for (int pass = 0; pass < 2; pass++) {
    glBindFramebuffer(GL_FRAMEBUFFER, r->bloom_fbo[1 - pass]);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, r->bloom_tex[pass]);
    glUniform1i(glGetUniformLocation(r->prog_blur, "uSource"), 0);
    glUniform2f(glGetUniformLocation(r->prog_blur, "uDir"), pass == 0 ? 1.0f / (float)r->width : 0.0f, pass == 0 ? 0.0f : 1.0f / (float)r->height);
    fs_tri();
  }

  /* ------------------------------------------------------------- composite */
  if (getenv("VS_SHOW_GBUF")) {
    /* 1 = albedo, 2 = normal, 3 = depth. */
    GLenum att = GL_COLOR_ATTACHMENT0;
    if (getenv("VS_SHOW_GBUF")[0] == '2') att = GL_COLOR_ATTACHMENT1;
    glBindFramebuffer(GL_READ_FRAMEBUFFER, r->gbuf_fbo);
    glReadBuffer(att);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, r->final_fbo);
    glBlitFramebuffer(0, 0, r->width, r->height, 0, 0, r->width, r->height,
                      GL_COLOR_BUFFER_BIT, GL_NEAREST);
    return;
  }
  glBindFramebuffer(GL_FRAMEBUFFER, r->final_fbo);
  glViewport(0, 0, r->width, r->height);
  glUseProgram(r->prog_composite);
  glActiveTexture(GL_TEXTURE0);
  glBindTexture(GL_TEXTURE_2D, r->hdr_tex);
  glUniform1i(glGetUniformLocation(r->prog_composite, "uHDR"), 0);
  glActiveTexture(GL_TEXTURE1);
  glBindTexture(GL_TEXTURE_2D, r->bloom_tex[1]);
  glUniform1i(glGetUniformLocation(r->prog_composite, "uBloom"), 1);
  glUniform1f(glGetUniformLocation(r->prog_composite, "uBloomStrength"), 0.55f);
  fs_tri();
}

void vs_renderer_readback(vs_renderer* r, uint8_t* rgba) {
  glBindFramebuffer(GL_FRAMEBUFFER, r->final_fbo);
  glReadBuffer(GL_COLOR_ATTACHMENT0);
  glPixelStorei(GL_PACK_ALIGNMENT, 1);
  glReadPixels(0, 0, r->width, r->height, GL_RGBA, GL_UNSIGNED_BYTE, rgba);
}
