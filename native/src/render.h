/* Deferred renderer: shadow cascades, G-buffer, sky+lighting, bloom, composite. */
#ifndef VS_RENDER_H
#define VS_RENDER_H

#include "core.h"
#include "gl.h"
#include "terrain.h"
#include "foliage.h"

#define VS_CASCADES 4
#define VS_SHADOW_SIZE 2048

typedef struct {
  mat4 view_proj, view, proj, inv_view_proj, prev_view_proj;
  mat4 shadow_mat[VS_CASCADES];
  vec4 cam_pos;        /* xyz, time */
  vec4 sun_dir;        /* xyz, intensity */
  vec4 sun_color;      /* rgb, exposure */
  vec4 sky_zenith;     /* rgb, cloud cover */
  vec4 sky_horizon;    /* rgb, cloud sharpness */
  vec4 fog;            /* density, height falloff, base, scatter */
  vec4 fog_color;      /* rgb, ambient */
  vec4 wind;           /* xyz dir, strength */
  vec4 cascade_splits;
  vec4 cascade_scale[VS_CASCADES];
  vec4 cascade_offset[VS_CASCADES];
  vec4 viewport;       /* w, h, 1/w, 1/h */
  vec4 misc;           /* lodScale, cloudTime, wetness, frame */
  vec4 ambient;        /* rgb, ao strength */
  vec4 player;         /* xyz, strength */
  vec4 entity[8];
  vec4 entity_str[2];
  vec4 grade;
} vs_scene_ubo;

typedef struct {
  int width, height;
  int shadow_size;

  /* targets */
  GLuint gbuf_fbo;
  GLuint g_albedo, g_normal, g_depth;
  GLuint hdr_fbo, hdr_tex;
  GLuint bloom_fbo[2], bloom_tex[2];
  GLuint shadow_fbo, shadow_tex;
  GLuint final_fbo, final_tex, final_depth;

  /* programs */
  GLuint prog_terrain_build;
  GLuint prog_terrain;
  GLuint prog_shadow;
  GLuint prog_lighting;
  GLuint prog_bright;
  GLuint prog_blur;
  GLuint prog_composite;
  GLuint prog_foliage_grass, prog_foliage_leaf, prog_foliage_trunk;
  GLuint prog_entity;

  /* shared buffers */
  GLuint scene_ubo;
  GLuint perm_ubo;
  GLuint terrain_ubo;
  GLuint vao_empty;

  /* terrain draw buffers */
  GLuint terrain_cmd_buf[1 + VS_CASCADES];
  GLuint terrain_rec_buf[1 + VS_CASCADES];
  GLuint terrain_build_buf;
  GLuint terrain_pool_buf;
  GLuint terrain_index_buf;
  int terrain_index_count;

  /* draw counts per pass */
  int pass_count[1 + VS_CASCADES];

  /* vegetation */
  vs_forest forest;

  /* cached shader uniform locations */
  GLint u_cam_pos;
  GLint u_shadow_pass;
} vs_renderer;

void vs_renderer_init(vs_renderer* r, int w, int h, const vs_terrain* t);
void vs_renderer_resize(vs_renderer* r, int w, int h);
void vs_renderer_shutdown(vs_renderer* r);
void vs_renderer_upload_scene(vs_renderer* r, const vs_scene_ubo* s);
void vs_renderer_upload_terrain(vs_renderer* r, const vs_terrain* t);
void vs_renderer_upload_perm(vs_renderer* r, const vs_noise* n, const vs_terrain_cfg* cfg);

/* Run a terrain geometry build for the given requests. */
void vs_renderer_build_terrain(vs_renderer* r, const vs_build_req* reqs, int count);

/* Draw one terrain pass. pass = -1 for camera, 0..3 for shadow cascades. */
void vs_renderer_draw_terrain(vs_renderer* r, const vs_terrain* t, int pass, const vs_frustum* f);

/* Full frame. */
void vs_renderer_setup_cascades(vs_scene_ubo* s, float near_plane, float far_plane);
void vs_renderer_frame(vs_renderer* r, const vs_terrain* t, vs_scene_ubo* s, float near_plane, float far_plane, float fov_y);

/* Read back the final image as RGBA8. */
void vs_renderer_readback(vs_renderer* r, uint8_t* rgba);

#endif
