#include "foliage.h"
#include "noise.h"

/* ================================================================== mesh == */
/* Vertex layout: pos(3) normal(3) colour(3) material(3) = 12 floats.
 * material = (roughness, ao, sway) */
#define VSTRIDE 12

typedef struct {
  float* v;
  uint32_t* idx;
  int nv, nidx, capv, capidx;
} mesh_buf;

static void mb_vert(mesh_buf* m, vec3 p, vec3 n, vec3 c, vec3 mat) {
  if (m->nv + VSTRIDE > m->capv) {
    m->capv = m->capv ? m->capv * 2 : 2048;
    m->v = (float*)realloc(m->v, (size_t)m->capv * sizeof(float));
  }
  float* d = m->v + m->nv;
  d[0] = p.x; d[1] = p.y; d[2] = p.z;
  d[3] = n.x; d[4] = n.y; d[5] = n.z;
  d[6] = c.x; d[7] = c.y; d[8] = c.z;
  d[9] = mat.x; d[10] = mat.y; d[11] = mat.z;
  m->nv += VSTRIDE;
}

static uint32_t mb_push(mesh_buf* m, vec3 p, vec3 n, vec3 c, vec3 mat) {
  uint32_t i = (uint32_t)(m->nv / VSTRIDE);
  mb_vert(m, p, n, c, mat);
  return i;
}

static void mb_tri(mesh_buf* m, uint32_t a, uint32_t b, uint32_t c) {
  if (m->nidx + 3 > m->capidx) {
    m->capidx = m->capidx ? m->capidx * 2 : 3072;
    m->idx = (uint32_t*)realloc(m->idx, (size_t)m->capidx * sizeof(uint32_t));
  }
  m->idx[m->nidx++] = a;
  m->idx[m->nidx++] = b;
  m->idx[m->nidx++] = c;
}

/* -------------------------------------------------------------- primitives */

/* UV sphere perturbed by a hash so blobs read organic rather than like balls. */
static void add_blob(mesh_buf* m, vec3 center, vec3 radii, vec3 color,
                     float jitter, uint32_t seed, vec3 mat) {
  enum { RINGS = 6, SEGS = 8 };
  uint32_t base = (uint32_t)(m->nv / VSTRIDE);
  for (int r = 0; r <= RINGS; r++) {
    float v = (float)r / (float)RINGS;
    float phi = v * VS_PI;
    for (int s = 0; s < SEGS; s++) {
      float u = (float)s / (float)SEGS;
      float theta = u * VS_TAU;
      vec3 dir = v3(sinf(phi) * cosf(theta), cosf(phi), sinf(phi) * sinf(theta));
      float k = 1.0f + (vs_cell_rand(r * 97 + 3, s * 61 + 7, seed) - 0.5f) * 2.0f * jitter;
      vec3 p = v3add(center, v3(dir.x * radii.x * k, dir.y * radii.y * k, dir.z * radii.z * k));
      vec3 n = v3norm(v3(dir.x / radii.x, dir.y / radii.y, dir.z / radii.z));
      /* Slight vertical colour gradient: brighter on top. */
      vec3 c = v3scale(color, 0.82f + 0.32f * (dir.y * 0.5f + 0.5f));
      mb_vert(m, p, n, c, mat);
    }
  }
  for (int r = 0; r < RINGS; r++) {
    for (int s = 0; s < SEGS; s++) {
      uint32_t a = base + (uint32_t)(r * SEGS + s);
      uint32_t b = base + (uint32_t)(r * SEGS + (s + 1) % SEGS);
      uint32_t c = base + (uint32_t)((r + 1) * SEGS + s);
      uint32_t d = base + (uint32_t)((r + 1) * SEGS + (s + 1) % SEGS);
      mb_tri(m, a, c, b);
      mb_tri(m, b, c, d);
    }
  }
}

/* Tapered hexagonal trunk from y=0 to y=1. */
static void add_trunk(mesh_buf* m, vec3 color, vec3 mat) {
  enum { SEGS = 6 };
  float y0 = 0.0f, y1 = 0.62f, r0 = 0.075f, r1 = 0.030f;
  for (int s = 0; s < SEGS; s++) {
    float a0 = (float)s / (float)SEGS * VS_TAU;
    float a1 = (float)(s + 1) / (float)SEGS * VS_TAU;
    vec3 d0 = v3(cosf(a0), 0.0f, sinf(a0));
    vec3 d1 = v3(cosf(a1), 0.0f, sinf(a1));
    vec3 n0 = v3norm(v3(d0.x, 0.22f, d0.z));
    vec3 n1 = v3norm(v3(d1.x, 0.22f, d1.z));
    uint32_t v00 = mb_push(m, v3(d0.x * r0, y0, d0.z * r0), n0, color, mat);
    uint32_t v10 = mb_push(m, v3(d1.x * r0, y0, d1.z * r0), n1, color, mat);
    uint32_t v01 = mb_push(m, v3(d0.x * r1, y1, d0.z * r1), n0, color, mat);
    uint32_t v11 = mb_push(m, v3(d1.x * r1, y1, d1.z * r1), n1, color, mat);
    mb_tri(m, v00, v01, v10);
    mb_tri(m, v10, v01, v11);
  }
}

/* --------------------------------------------------------------- tree mesh */
static void build_tree_mesh(mesh_buf* m) {
  memset(m, 0, sizeof(*m));
  vec3 bark = v3(0.200f, 0.140f, 0.085f);
  vec3 wood = v3(0.95f, 0.85f, 0.35f);   /* roughness, ao, sway */
  add_trunk(m, bark, wood);

  /* A cluster of overlapping blobs: ragged silhouette, no lollipop look. */
  static const float cl[][4] = {
    {  0.00f, 0.70f,  0.00f, 0.42f },
    {  0.26f, 0.86f,  0.06f, 0.31f },
    { -0.24f, 0.84f, -0.08f, 0.30f },
    {  0.05f, 1.04f,  0.12f, 0.28f },
    { -0.07f, 1.10f, -0.10f, 0.24f },
    {  0.20f, 0.62f, -0.20f, 0.25f },
    { -0.18f, 0.60f,  0.20f, 0.24f },
  };
  vec3 leaf = v3(0.86f, 0.55f, 0.55f);   /* leaves: rougher, translucent, sway */
  for (int i = 0; i < 7; i++) {
    float shade = 0.82f + (float)((i * 37) % 11) * 0.045f;
    vec3 col = v3(0.115f * shade, 0.260f * shade, 0.080f * shade);
    add_blob(m, v3(cl[i][0], cl[i][1], cl[i][2]),
             v3(cl[i][3], cl[i][3] * 0.90f, cl[i][3]),
             col, 0.24f, 0x51ee7u + (uint32_t)i * 7919u, leaf);
  }
}

/* -------------------------------------------------------------- grass mesh */
/* One tapered, bent blade. Built as a short triangle strip. */
/* One tapered blade. `tilt` splays it outward from vertical, `bend` adds a
   gentle curve so the tip droops. The blade narrows to a point at the tip. */
static void add_blade(mesh_buf* m, float yaw, float height, float width,
                      float tilt, float bend, float lean, vec3 c0, vec3 c1, vec3 mat) {
  enum { SEG = 4 };
  vec3 dir = v3(cosf(yaw), 0.0f, sinf(yaw));
  vec3 side = v3(-sinf(yaw), 0.0f, cosf(yaw));
  uint32_t prevL = 0, prevR = 0;
  for (int i = 0; i <= SEG; i++) {
    float t = (float)i / (float)SEG;
    float h = height * t;
    float w = width * (1.0f - t * 0.95f);
    float out = (tilt + bend * t * t) * height;
    float lx = lean * height * t;
    vec3 c = v3(dir.x * out + side.x * lx, h, dir.z * out + side.z * lx);
    /* Tilt the normal opposite the lean so blades catch the sky. */
    vec3 n = v3norm(v3(-dir.x * tilt * 0.9f, 1.0f, -dir.z * tilt * 0.9f));
    uint32_t L = mb_push(m, v3add(c, v3(-side.x * w, 0.0f, -side.z * w)), n, v3lerp(c0, c1, t), mat);
    uint32_t R = mb_push(m, v3add(c, v3(side.x * w, 0.0f, side.z * w)), n, v3lerp(c0, c1, t), mat);
    if (i > 0) {
      mb_tri(m, prevL, prevR, L);
      mb_tri(m, R, prevR, L);
    }
    prevL = L;
    prevR = R;
  }
}

static void build_grass_mesh(mesh_buf* m) {
  memset(m, 0, sizeof(*m));
  vec3 mat = v3(0.90f, 0.60f, 1.0f);   /* rough, brighter base, full sway */
  vec3 base = v3(0.062f, 0.105f, 0.038f);
  vec3 tip  = v3(0.165f, 0.240f, 0.075f);
  /* A tuft is a handful of blades fanned out from one point. */
  for (int i = 0; i < 24; i++) {
    float yaw = (float)i * 0.2618f + 0.37f;
    float h = 0.16f + 0.16f * ((float)((i * 29) % 7) / 7.0f);
    float tilt = 0.06f + 0.22f * ((float)((i * 13) % 5) / 5.0f);
    float bend = 0.10f + 0.16f * ((float)((i * 7) % 4) / 4.0f);
    float lean = ((float)((i * 17) % 9) - 4.0f) * 0.008f;
    add_blade(m, yaw, h, 0.013f, tilt, bend, lean, base, tip, mat);
  }
}

/* --------------------------------------------------------------- rock mesh */
static void build_rock_mesh(mesh_buf* m) {
  memset(m, 0, sizeof(*m));
  vec3 mat = v3(0.80f, 0.90f, 0.0f);
  /* Flattened, moderately perturbed sphere: reads as a weathered boulder
     rather than a potato. */
  add_blob(m, v3(0.0f, 0.14f, 0.0f), v3(0.42f, 0.22f, 0.38f),
           v3(0.235f, 0.230f, 0.220f), 0.30f, 0x9c0deu, mat);
}

/* ---------------------------------------------------------------- layer init */
static void layer_init(vs_layer* L, mesh_buf* m, int cap, int two_sided) {
  L->cap = cap;
  L->count = 0;
  L->items = (vs_instance*)calloc((size_t)cap, sizeof(vs_instance));
  L->two_sided = two_sided;

  glGenVertexArrays(1, &L->vao);
  glBindVertexArray(L->vao);
  glGenBuffers(1, &L->vbo);
  glBindBuffer(GL_ARRAY_BUFFER, L->vbo);
  glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)(m->nv * sizeof(float)), m->v, GL_STATIC_DRAW);
  const GLsizei stride = VSTRIDE * sizeof(float);
  glEnableVertexAttribArray(0);
  glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, stride, (void*)0);
  glEnableVertexAttribArray(1);
  glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, stride, (void*)(3 * sizeof(float)));
  glEnableVertexAttribArray(2);
  glVertexAttribPointer(2, 3, GL_FLOAT, GL_FALSE, stride, (void*)(6 * sizeof(float)));
  glEnableVertexAttribArray(3);
  glVertexAttribPointer(3, 3, GL_FLOAT, GL_FALSE, stride, (void*)(9 * sizeof(float)));

  glGenBuffers(1, &L->ibo);
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, L->ibo);
  glBufferData(GL_ELEMENT_ARRAY_BUFFER, (GLsizeiptr)(m->nidx * sizeof(uint32_t)),
               m->idx, GL_STATIC_DRAW);
  L->index_count = m->nidx;

  free(m->v);
  free(m->idx);
  memset(m, 0, sizeof(*m));
}

/* -------------------------------------------------------------------- init */
void vs_forest_init(vs_forest* f, uint32_t seed) {
  memset(f, 0, sizeof(*f));
  f->seed = seed ? seed : 1337u;

  f->prog = vs_shader_program("native/shaders/foliage.vert",
                              "native/shaders/foliage.frag", NULL);

  mesh_buf m;
  build_tree_mesh(&m);
  layer_init(&f->trees, &m, VS_TREE_MAX, 0);
  build_grass_mesh(&m);
  layer_init(&f->grass, &m, VS_GRASS_MAX, 1);
  build_rock_mesh(&m);
  layer_init(&f->rocks, &m, VS_ROCK_MAX, 0);

  glGenBuffers(1, &f->ssbo_a);
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, f->ssbo_a);
  glBufferData(GL_SHADER_STORAGE_BUFFER, (GLsizeiptr)(sizeof(vec4) * VS_TREE_MAX), NULL, GL_DYNAMIC_DRAW);
  glGenBuffers(1, &f->ssbo_b);
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, f->ssbo_b);
  glBufferData(GL_SHADER_STORAGE_BUFFER, (GLsizeiptr)(sizeof(vec4) * VS_TREE_MAX), NULL, GL_DYNAMIC_DRAW);
}

void vs_forest_shutdown(vs_forest* f) {
  free(f->trees.items);
  free(f->grass.items);
  free(f->rocks.items);
  memset(f, 0, sizeof(*f));
}

/* --------------------------------------------------------------- placement */
static float forest_density(const vs_terrain* t, float x, float z) {
  float v1 = vs_fbm(&t->noise, x * 0.0009f, z * 0.0009f, 3);
  float v2 = vs_fbm(&t->noise, x * 0.0022f + 17.0f, z * 0.0022f - 9.0f, 2);
  return vs_saturate(v1 * 0.5f + 0.5f) * 0.75f + vs_saturate(v2 * 0.5f + 0.5f) * 0.25f;
}

void vs_forest_update(vs_forest* f, const vs_terrain* t, vec3 eye) {
  if (f->valid) {
    float dx = eye.x - f->center.x;
    float dz = eye.z - f->center.y;
    if (dx * dx + dz * dz < 10.0f * 10.0f) return;
  }
  f->center = v2(eye.x, eye.z);
  f->valid = 1;
  const uint32_t seed = f->seed;

  /* ---- trees: 1.15 km radius, thinned with distance ---------------------- */
  {
    const float R = 1150.0f, cell = 15.0f, treeLine = 1150.0f;
    int n = 0;
    for (int cz = (int)floorf((eye.z - R) / cell); cz <= (int)ceilf((eye.z + R) / cell); cz++) {
      for (int cx = (int)floorf((eye.x - R) / cell); cx <= (int)ceilf((eye.x + R) / cell); cx++) {
        if (n >= f->trees.cap) break;
        float r0 = vs_cell_rand(cx, cz, seed + 1u);
        float r1 = vs_cell_rand(cx, cz, seed + 2u);
        float r2 = vs_cell_rand(cx, cz, seed + 3u);
        float r3 = vs_cell_rand(cx, cz, seed + 4u);
        float wx = ((float)cx + r0) * cell;
        float wz = ((float)cz + r1) * cell;
        float dx = wx - eye.x, dz = wz - eye.z;
        if (dx * dx + dz * dz > R * R) continue;
        float h = vs_terrain_height(t, wx, wz);
        if (h < 3.5f || h > treeLine) continue;
        if (vs_terrain_slope(t, wx, wz) > 0.62f) continue;
        float prob = 0.14f + forest_density(t, wx, wz) * 0.72f;
        if (dx * dx + dz * dz > 700.0f * 700.0f) prob *= 0.55f;
        if (r2 > prob) continue;
        vs_instance* tr = &f->trees.items[n++];
        tr->pos = v3(wx, h - 0.20f, wz);
        tr->scale = 7.0f + r3 * 12.0f;
        tr->rot = vs_cell_rand(cx, cz, seed + 5u) * VS_TAU;
        float tint = 0.8f + vs_cell_rand(cx, cz, seed + 6u) * 0.45f;
        float cold = vs_smoothstep(650.0f, 1050.0f, h);
        tr->color = v3(0.62f + 0.18f * tint, 0.80f + 0.20f * tint, 0.56f - cold * 0.20f);
      }
    }
    f->trees.count = n;
  }

  /* ---- grass: dense ground cover near the camera ------------------------ */
  {
    const float R = 30.0f, cell = 0.16f;
    int n = 0;
    for (int cz = (int)floorf((eye.z - R) / cell); cz <= (int)ceilf((eye.z + R) / cell); cz++) {
      for (int cx = (int)floorf((eye.x - R) / cell); cx <= (int)ceilf((eye.x + R) / cell); cx++) {
        if (n >= f->grass.cap) break;
        float r0 = vs_cell_rand(cx, cz, seed + 11u);
        float r1 = vs_cell_rand(cx, cz, seed + 12u);
        float r2 = vs_cell_rand(cx, cz, seed + 13u);
        float r3 = vs_cell_rand(cx, cz, seed + 14u);
        float wx = ((float)cx + r0) * cell;
        float wz = ((float)cz + r1) * cell;
        float dx = wx - eye.x, dz = wz - eye.z;
        float d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        float h = vs_terrain_height(t, wx, wz);
        if (h < 2.0f) continue;
        float slope = vs_terrain_slope(t, wx, wz);
        if (slope > 1.6f) continue;
        /* Thinner on dry rock, thicker in the green. */
        float dens = forest_density(t, wx, wz);
        float prob = 0.35f + dens * 0.55f;
        /* Fade out toward the edge so the disc boundary is not visible. */
        prob *= 1.0f - vs_smoothstep(0.62f, 1.0f, sqrtf(d2) / R);
        /* Sparse scrub on steep faces, dense sward on gentle ground. */
        prob *= 1.0f - vs_smoothstep(0.55f, 1.5f, slope) * 0.75f;
        if (r2 > prob) continue;
        vs_instance* g = &f->grass.items[n++];
        g->pos = v3(wx, h - 0.02f, wz);
        g->scale = 0.8f + r3 * 0.7f;
        g->rot = vs_cell_rand(cx, cz, seed + 15u) * VS_TAU;
        float tint = 0.80f + vs_cell_rand(cx, cz, seed + 16u) * 0.45f;
        g->color = v3(0.88f * tint, 0.98f * tint, 0.82f * tint);
      }
    }
    f->grass.count = n;
  }

  /* ---- rocks: scattered boulders --------------------------------------- */
  {
    const float R = 90.0f, cell = 3.4f;
    int n = 0;
    for (int cz = (int)floorf((eye.z - R) / cell); cz <= (int)ceilf((eye.z + R) / cell); cz++) {
      for (int cx = (int)floorf((eye.x - R) / cell); cx <= (int)ceilf((eye.x + R) / cell); cx++) {
        if (n >= f->rocks.cap) break;
        float r0 = vs_cell_rand(cx, cz, seed + 21u);
        float r1 = vs_cell_rand(cx, cz, seed + 22u);
        float r2 = vs_cell_rand(cx, cz, seed + 23u);
        float r3 = vs_cell_rand(cx, cz, seed + 24u);
        float wx = ((float)cx + r0) * cell;
        float wz = ((float)cz + r1) * cell;
        float dx = wx - eye.x, dz = wz - eye.z;
        if (dx * dx + dz * dz > R * R) continue;
        float h = vs_terrain_height(t, wx, wz);
        if (h < 1.0f) continue;
        /* Boulders favour steeper ground. */
        float slope = vs_terrain_slope(t, wx, wz);
        float prob = 0.05f + slope * 0.35f;
        if (r2 > prob) continue;
        vs_instance* k = &f->rocks.items[n++];
        k->pos = v3(wx, h - 0.12f, wz);
        k->scale = 0.35f + r3 * 1.5f;
        k->rot = vs_cell_rand(cx, cz, seed + 25u) * VS_TAU;
        float tint = 0.75f + vs_cell_rand(cx, cz, seed + 26u) * 0.5f;
        k->color = v3(tint, tint * 0.98f, tint * 0.94f);
      }
    }
    f->rocks.count = n;
  }
}

/* -------------------------------------------------------------------- draw */
static void upload_layer(vs_forest* f, vs_layer* L) {
  static vec4 a[VS_TREE_MAX];
  static vec4 b[VS_TREE_MAX];
  int n = L->count;
  if (n <= 0) return;
  if (n > VS_TREE_MAX) n = VS_TREE_MAX;
  for (int i = 0; i < n; i++) {
    vs_instance* t = &L->items[i];
    a[i] = v4(t->pos.x, t->pos.y, t->pos.z, t->scale);
    b[i] = v4(t->rot, t->color.x, t->color.y, t->color.z);
  }
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, f->ssbo_a);
  glBufferSubData(GL_SHADER_STORAGE_BUFFER, 0, sizeof(vec4) * n, a);
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, f->ssbo_b);
  glBufferSubData(GL_SHADER_STORAGE_BUFFER, 0, sizeof(vec4) * n, b);
}

static void draw_layer(vs_forest* f, vs_layer* L) {
  if (L->count <= 0) return;
  upload_layer(f, L);
  if (L->two_sided) glDisable(GL_CULL_FACE);
  else glEnable(GL_CULL_FACE);
  glBindVertexArray(L->vao);
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, L->ibo);
  glDrawElementsInstanced(GL_TRIANGLES, L->index_count, GL_UNSIGNED_INT, NULL, L->count);
}

void vs_forest_draw(vs_forest* f) {
  if (f->prog == 0) return;
  if (f->trees.count + f->grass.count + f->rocks.count <= 0) return;
  glUseProgram(f->prog);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 6, f->ssbo_a);
  glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 7, f->ssbo_b);
  draw_layer(f, &f->trees);
  draw_layer(f, &f->grass);
  draw_layer(f, &f->rocks);
  glEnable(GL_CULL_FACE);
}
