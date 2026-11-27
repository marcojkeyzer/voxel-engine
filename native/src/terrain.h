/* Infinite voxel terrain: world-aligned quadtree with nested LODs.
 *
 * A node is a 64x64 quad tile whose vertex spacing equals the voxel size of
 * its LOD. LOD L+1 has exactly twice the voxel size of LOD L and is aligned
 * to the same grid, so a coarse node's vertices are a strict subset of the
 * fine node's vertices. That nesting makes LOD transitions crack free without
 * skirts: the vertex shader simply morphs each vertex toward its parent-grid
 * neighbour as the camera approaches the split distance (CDLOD).
 *
 * Split distance per LOD is  C * voxel^(2/3).  A ground-plane triangle's
 * projected area falls off as 1/d^3, so s^(2/3) keeps screen-space error
 * roughly constant. Near the camera that yields 0.5 m voxels; far away it
 * yields kilometre-sized "averaged blobs" that still read as real geometry.
 */
#ifndef VS_TERRAIN_H
#define VS_TERRAIN_H

#include "core.h"
#include "noise.h"
#include "gl.h"

#define VS_TERRAIN_GRID   64
#define VS_TERRAIN_VERTS  65
#define VS_TERRAIN_PAGE_VERTS (VS_TERRAIN_VERTS * VS_TERRAIN_VERTS)
#define VS_TERRAIN_INDICES (VS_TERRAIN_GRID * VS_TERRAIN_GRID * 6)

typedef struct {
  float base_voxel;    /* LOD 0 voxel size (metres) */
  int   lod_max;
  float lod_scale;     /* split-distance scale; larger = coarser */
  float far_dist;
  float voxel_quant;   /* height quantisation (metres) */
  uint32_t seed;
  int   page_capacity;
} vs_terrain_cfg;

typedef struct {
  vec3  origin;
  float size;
  float spacing;
  int   lod;
  float s0, s1;
  uint32_t page;
  uint64_t id;
  float dist;
  bool  visible;
} vs_tnode;

typedef struct {
  vec4 origin_size;   /* x, z, size, lod */
  vec4 params;        /* s0, s1, page, spacing */
  uint32_t page;
  uint32_t pad[3];
} vs_build_req;

typedef struct {
  vec4 origin_size;
  vec4 params;
  vec4 bounds;        /* minY, maxY, dist, 0 */
} vs_node_rec;

typedef struct {
  uint32_t count;
  uint32_t instance_count;
  uint32_t first_index;
  int32_t  base_vertex;
  uint32_t base_instance;
} vs_draw_cmd;

typedef struct vs_page {
  uint64_t key;
  uint32_t page;
  uint32_t frame;
  int32_t  lod, tx, tz;
  uint8_t  used;
} vs_page;

typedef struct {
  vs_terrain_cfg cfg;
  vs_noise noise;
  float split[40];
  float voxel[40];
  float root_size;

  vs_tnode* nodes;
  int node_count, node_cap;

  vs_tnode* build;
  int build_count, build_cap;

  vs_page* pages;
  int page_cap;
  uint32_t* page_table;      /* key -> page index + 1 */
  uint8_t*  page_table_used;
  int page_table_cap;
  uint32_t* free_list;
  int free_count;
  uint32_t frame;
} vs_terrain;

typedef struct {
  vec4 planes[6];
  vec3 eye;
} vs_frustum;

void vs_terrain_init(vs_terrain* t, const vs_terrain_cfg* cfg);
void vs_terrain_shutdown(vs_terrain* t);

float vs_terrain_height(const vs_terrain* t, float x, float z);
float vs_terrain_slope(const vs_terrain* t, float x, float z);

void vs_frustum_from_matrix(vs_frustum* f, mat4 view_proj, vec3 eye);
bool vs_frustum_box_test(const vs_frustum* f, float x, float z, float size);

/* Rebuild the visible node set. Returns the number of nodes. */
int vs_terrain_update(vs_terrain* t, vec3 eye, const vs_frustum* frustums, int frustum_count);

/* Nodes that need geometry this frame. */
int vs_terrain_take_builds(vs_terrain* t, vs_build_req* out, int cap);

typedef struct { vec3 pos; float yaw; } vs_spawn;
vs_spawn vs_terrain_find_spawn(vs_terrain* t);

#endif
