#include "terrain.h"

/* ------------------------------------------------------------------ misc */
float vs_terrain_height(const vs_terrain* t, float x, float z) {
  return vs_land_height(&t->noise, x, z);
}

float vs_terrain_slope(const vs_terrain* t, float x, float z) {
  const float e = 1.5f;
  float hx = vs_land_height(&t->noise, x + e, z) - vs_land_height(&t->noise, x - e, z);
  float hz = vs_land_height(&t->noise, x, z + e) - vs_land_height(&t->noise, x, z - e);
  return sqrtf(hx * hx + hz * hz) / (2.0f * e);
}

void vs_frustum_from_matrix(vs_frustum* f, mat4 vp, vec3 eye) {
  const float* m = vp.m;
  vec4 r0 = { m[0], m[4], m[8],  m[12] };
  vec4 r1 = { m[1], m[5], m[9],  m[13] };
  vec4 r2 = { m[2], m[6], m[10], m[14] };
  vec4 r3 = { m[3], m[7], m[11], m[15] };
  vec4 pl[6];
  pl[0] = (vec4){ r3.x + r0.x, r3.y + r0.y, r3.z + r0.z, r3.w + r0.w };
  pl[1] = (vec4){ r3.x - r0.x, r3.y - r0.y, r3.z - r0.z, r3.w - r0.w };
  pl[2] = (vec4){ r3.x + r1.x, r3.y + r1.y, r3.z + r1.z, r3.w + r1.w };
  pl[3] = (vec4){ r3.x - r1.x, r3.y - r1.y, r3.z - r1.z, r3.w - r1.w };
  pl[4] = (vec4){ r3.x + r2.x, r3.y + r2.y, r3.z + r2.z, r3.w + r2.w };
  pl[5] = (vec4){ r3.x - r2.x, r3.y - r2.y, r3.z - r2.z, r3.w - r2.w };
  for (int i = 0; i < 6; i++) {
    float len = sqrtf(pl[i].x * pl[i].x + pl[i].y * pl[i].y + pl[i].z * pl[i].z);
    if (len > 1e-6f) { pl[i].x /= len; pl[i].y /= len; pl[i].z /= len; pl[i].w /= len; }
    f->planes[i] = pl[i];
  }
  f->eye = eye;
}

static bool frustum_box(const vs_frustum* f, float x0, float x1, float z0, float z1, float y0, float y1) {
  for (int i = 0; i < 6; i++) {
    vec4 p = f->planes[i];
    float px = p.x > 0 ? x1 : x0;
    float py = p.y > 0 ? y1 : y0;
    float pz = p.z > 0 ? z1 : z0;
    if (p.x * px + p.y * py + p.z * pz + p.w < 0) return false;
  }
  return true;
}

static float dist_box_xz(float ex, float ez, float x0, float x1, float z0, float z1) {
  float dx = 0, dz = 0;
  if (ex < x0) dx = x0 - ex; else if (ex > x1) dx = ex - x1;
  if (ez < z0) dz = z0 - ez; else if (ez > z1) dz = ez - z1;
  return sqrtf(dx * dx + dz * dz);
}

static uint64_t node_key(int lod, int64_t tx, int64_t tz) {
  uint64_t k = (uint64_t)(uint32_t)lod;
  k = k * 0x9E3779B97F4A7C15ULL;
  k ^= (uint64_t)(uint32_t)tx * 0xC2B2AE3D27D4EB4FULL;
  k ^= (uint64_t)(uint32_t)tz * 0x165667B19E3779F9ULL;
  k ^= k >> 29;
  return k;
}

static uint32_t page_hash(uint64_t k) {
  k ^= k >> 33; k *= 0xff51afd7ed558ccdULL; k ^= k >> 33; k *= 0xc4ceb9fe1a85ec53ULL; k ^= k >> 33;
  return (uint32_t)k;
}

/* ------------------------------------------------------------- page cache */
static void table_rebuild(vs_terrain* t) {
  memset(t->page_table_used, 0, (size_t)t->page_table_cap);
  uint32_t mask = (uint32_t)t->page_table_cap - 1;
  for (int i = 0; i < t->page_cap; i++) {
    vs_page* p = &t->pages[i];
    if (!p->used) continue;
    uint32_t s = page_hash(p->key) & mask;
    for (int n = 0; n < t->page_table_cap; n++) {
      if (!t->page_table_used[s]) {
        t->page_table_used[s] = 1;
        t->page_table[s] = (uint32_t)i + 1;
        break;
      }
      s = (s + 1) & mask;
    }
  }
}

static vs_page* page_find(vs_terrain* t, uint64_t key) {
  uint32_t mask = (uint32_t)t->page_table_cap - 1;
  uint32_t s = page_hash(key) & mask;
  for (int n = 0; n < t->page_table_cap; n++) {
    if (!t->page_table_used[s]) return NULL;
    uint32_t pi = t->page_table[s];
    if (pi) {
      vs_page* p = &t->pages[pi - 1];
      if (p->used && p->key == key) return p;
    }
    s = (s + 1) & mask;
  }
  return NULL;
}

static void page_insert(vs_terrain* t, vs_page* p) {
  uint32_t mask = (uint32_t)t->page_table_cap - 1;
  uint32_t s = page_hash(p->key) & mask;
  for (int n = 0; n < t->page_table_cap; n++) {
    if (!t->page_table_used[s]) {
      t->page_table_used[s] = 1;
      t->page_table[s] = (uint32_t)(p->page) + 1;
      return;
    }
    uint32_t pi = t->page_table[s];
    if (pi) {
      vs_page* q = &t->pages[pi - 1];
      if (!q->used || q->key != p->key) {
        /* Reuse a stale slot. */
        t->page_table[s] = (uint32_t)(p->page) + 1;
        return;
      }
    }
    s = (s + 1) & mask;
  }
}

static uint32_t page_alloc(vs_terrain* t) {
  if (t->free_count > 0) return t->free_list[--t->free_count];
  /* Evict the least recently used page. */
  uint32_t best = 0xFFFFFFFFu;
  uint32_t best_frame = 0xFFFFFFFFu;
  for (int i = 0; i < t->page_cap; i++) {
    vs_page* p = &t->pages[i];
    if (!p->used) continue;
    if (p->frame == t->frame) continue;
    if (p->frame < best_frame) { best_frame = p->frame; best = (uint32_t)i; }
  }
  if (best == 0xFFFFFFFFu) return 0xFFFFFFFFu;
  t->pages[best].used = 0;
  return best;
}

/* ------------------------------------------------------------------ init */
void vs_terrain_init(vs_terrain* t, const vs_terrain_cfg* cfg) {
  memset(t, 0, sizeof(*t));
  t->cfg = *cfg;
  if (t->cfg.base_voxel <= 0) t->cfg.base_voxel = 0.5f;
  if (t->cfg.lod_max <= 0) t->cfg.lod_max = 13;
  if (t->cfg.lod_scale <= 0) t->cfg.lod_scale = 253.0f;
  if (t->cfg.far_dist <= 0) t->cfg.far_dist = 70000.0f;
  if (t->cfg.voxel_quant <= 0) t->cfg.voxel_quant = 0.125f;
  if (t->cfg.page_capacity <= 0) t->cfg.page_capacity = 4096;
  vs_noise_init(&t->noise, cfg->seed ? cfg->seed : 1337u);

  for (int i = 0; i <= t->cfg.lod_max; i++) {
    float v = t->cfg.base_voxel * (float)(1 << i);
    t->voxel[i] = v;
    t->split[i] = t->cfg.lod_scale * powf(v, 2.0f / 3.0f);
  }
  t->voxel[t->cfg.lod_max + 1] = t->voxel[t->cfg.lod_max] * 2.0f;
  t->split[t->cfg.lod_max + 1] = t->cfg.far_dist;
  t->root_size = (float)VS_TERRAIN_GRID * t->voxel[t->cfg.lod_max];

  t->page_cap = t->cfg.page_capacity;
  t->pages = (vs_page*)calloc((size_t)t->page_cap, sizeof(vs_page));
  t->page_table_cap = 8192;
  t->page_table = (uint32_t*)calloc((size_t)t->page_table_cap, sizeof(uint32_t));
  t->page_table_used = (uint8_t*)calloc((size_t)t->page_table_cap, 1);
  t->free_list = (uint32_t*)malloc(sizeof(uint32_t) * (size_t)t->page_cap);
  t->free_count = t->page_cap;
  for (int i = 0; i < t->page_cap; i++) t->free_list[i] = (uint32_t)(t->page_cap - 1 - i);

  t->node_cap = 8192;
  t->nodes = (vs_tnode*)calloc((size_t)t->node_cap, sizeof(vs_tnode));
  t->build_cap = 8192;
  t->build = (vs_tnode*)calloc((size_t)t->build_cap, sizeof(vs_tnode));
}

void vs_terrain_shutdown(vs_terrain* t) {
  free(t->pages); free(t->page_table); free(t->page_table_used);
  free(t->free_list); free(t->nodes); free(t->build);
  memset(t, 0, sizeof(*t));
}

/* --------------------------------------------------------------- descent */
typedef struct {
  vs_terrain* t;
  vec3 eye;
  const vs_frustum* frustums;
  int frustum_count;
  float far_dist;
} descent_ctx;

static void emit_node(descent_ctx* c, int lod, int64_t tx, int64_t tz, float size, float d) {
  vs_terrain* t = c->t;
  if (t->node_count >= t->node_cap) return;
  vs_tnode* n = &t->nodes[t->node_count++];
  n->origin.x = (float)tx * size;
  n->origin.z = (float)tz * size;
  n->size = size;
  n->lod = lod;
  n->spacing = size / (float)VS_TERRAIN_GRID;
  n->s0 = t->split[lod];
  n->s1 = t->split[lod + 1];
  n->id = node_key(lod, tx, tz);
  n->dist = d;
  n->visible = true;
}

static void descend(descent_ctx* c, int lod, int64_t tx, int64_t tz, float size) {
  float x0 = (float)tx * size, z0 = (float)tz * size;
  float x1 = x0 + size, z1 = z0 + size;
  float d = dist_box_xz(c->eye.x, c->eye.z, x0, x1, z0, z1);
  if (d > c->far_dist) return;
  if (c->frustums && !getenv("VS_NO_FRUSTUM_CULL")) {
    bool vis = false;
    for (int i = 0; i < c->frustum_count; i++) {
      if (frustum_box(&c->frustums[i], x0, x1, z0, z1, -600.0f, 3000.0f)) { vis = true; break; }
    }
    if (!vis) return;
  }
  if (lod > 0 && d < c->t->split[lod]) {
    float h = size * 0.5f;
    descend(c, lod - 1, tx * 2, tz * 2, h);
    descend(c, lod - 1, tx * 2 + 1, tz * 2, h);
    descend(c, lod - 1, tx * 2, tz * 2 + 1, h);
    descend(c, lod - 1, tx * 2 + 1, tz * 2 + 1, h);
    return;
  }
  emit_node(c, lod, tx, tz, size, d);
}

int vs_terrain_update(vs_terrain* t, vec3 eye, const vs_frustum* frustums, int frustum_count) {
  t->frame++;
  t->node_count = 0;
  t->build_count = 0;

  /* Reclaim pages that have not been touched for a while. */
  for (int i = 0; i < t->page_cap; i++) {
    vs_page* p = &t->pages[i];
    if (!p->used) continue;
    if (t->frame > p->frame + 12) {
      p->used = 0;
      t->free_list[t->free_count++] = (uint32_t)i;
    }
  }
  table_rebuild(t);

  /* The quadtree root is a single tile of size root_size. A camera sitting
     near a root-tile edge would only ever see that one tile, so we seed the
     descent from every root tile that can fall inside far_dist. */
  float size = t->root_size;
  int64_t tx0 = (int64_t)floorf((eye.x - t->cfg.far_dist) / size);
  int64_t tx1 = (int64_t)floorf((eye.x + t->cfg.far_dist) / size);
  int64_t tz0 = (int64_t)floorf((eye.z - t->cfg.far_dist) / size);
  int64_t tz1 = (int64_t)floorf((eye.z + t->cfg.far_dist) / size);
  descent_ctx c = { t, eye, frustums, frustum_count, t->cfg.far_dist };
  for (int64_t tz = tz0; tz <= tz1; tz++)
    for (int64_t tx = tx0; tx <= tx1; tx++)
      descend(&c, t->cfg.lod_max, tx, tz, size);

  for (int i = 0; i < t->node_count; i++) {
    vs_tnode* n = &t->nodes[i];
    vs_page* p = page_find(t, n->id);
    if (p) {
      p->frame = t->frame;
      n->page = p->page;
    } else {
      n->page = 0xFFFFFFFFu;
    }
  }
  return t->node_count;
}

int vs_terrain_take_builds(vs_terrain* t, vs_build_req* out, int cap) {
  int n = 0;
  for (int i = 0; i < t->node_count && n < cap; i++) {
    vs_tnode* nd = &t->nodes[i];
    if (nd->page != 0xFFFFFFFFu) continue;
    uint32_t page = page_alloc(t);
    if (page == 0xFFFFFFFFu) break;
    vs_page* p = &t->pages[page];
    p->key = nd->id;
    p->page = page;
    p->frame = t->frame;
    p->lod = nd->lod;
    p->tx = (int32_t)floorf(nd->origin.x / nd->size);
    p->tz = (int32_t)floorf(nd->origin.z / nd->size);
    p->used = 1;
    page_insert(t, p);
    nd->page = page;
    out[n].origin_size = (vec4){ nd->origin.x, nd->origin.z, nd->size, (float)nd->lod };
    out[n].params = (vec4){ nd->s0, nd->s1, (float)page, nd->spacing };
    out[n].page = page;
    n++;
  }
  return n;
}

/* ----------------------------------------------------------- spawn finder */
static float view_clear(vs_terrain* t, float x, float z, float h, float ang, float r, float peak) {
  float dx = cosf(ang), dz = sinf(ang);
  for (float s = 60; s < r; s += 60) {
    float hh = vs_terrain_height(t, x + dx * s, z + dz * s);
    float line = h + (peak - h) * (s / r);
    if (hh > line + 3.0f) return 0;
  }
  return 1;
}

vs_spawn vs_terrain_find_spawn(vs_terrain* t) {
  vs_spawn best = { { 0, 0, 0 }, 0 };
  float best_score = -1e30f;
  const float step = 96.0f;
  const float extent = 7000.0f;
  for (float gz = -extent; gz <= extent; gz += step) {
    for (float gx = -extent; gx <= extent; gx += step) {
      float h = vs_terrain_height(t, gx, gz);
      if (h < 8.0f || h > 900.0f) continue;
      float slope = vs_terrain_slope(t, gx, gz);
      if (slope > 0.55f) continue;
      float forest = vs_terrain_slope(t, gx + 40, gz + 40) * 0.2f;

      float peak = -1e9f, peak_ang = 0, peak_r = 0;
      for (int a = 0; a < 16; a++) {
        float ang = (float)a * (VS_TAU / 16.0f);
        for (int ri = 0; ri < 3; ri++) {
          float r = 900.0f + (float)ri * 900.0f;
          float h2 = vs_terrain_height(t, gx + cosf(ang) * r, gz + sinf(ang) * r);
          if (h2 > peak) { peak = h2; peak_ang = ang; peak_r = r; }
        }
      }
      float view = 0;
      if (peak > h + 25 && peak_r > 0) {
        if (view_clear(t, gx, gz, h, peak_ang, peak_r, peak)) {
          view = (peak - h) * 1.1f;
        }
      }
      float score = view - slope * 90.0f - fabsf(h - 60.0f) * 0.12f + forest * 4.0f;
      if (score > best_score) {
        best_score = score;
        best.pos = (vec3){ gx, h, gz };
        best.yaw = atan2f(cosf(peak_ang), -sinf(peak_ang));
      }
    }
  }
  if (best_score < -1e29f) {
    best.pos = (vec3){ 0, vs_terrain_height(t, 0, 0), 0 };
    best.yaw = 0;
  }
  return best;
}

bool vs_frustum_box_test(const vs_frustum* f, float x, float z, float size) {
  return frustum_box(f, x, x + size, z, z + size, -600.0f, 3000.0f);
}
