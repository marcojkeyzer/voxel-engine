/* Solid-geometry instanced vegetation and ground cover.
 *
 * Everything here is real polygon geometry: trees are trunk + canopy blobs,
 * grass is tapered blades, rocks are perturbed low-poly stones. Nothing is
 * camera-facing, so there are no billboards anywhere in the near field.
 *
 * Placement runs on a deterministic hash grid streamed around the camera, so
 * the world is stable and unbounded while only nearby instances cost draw time.
 */
#ifndef VS_FOLIAGE_H
#define VS_FOLIAGE_H

#include "core.h"
#include "gl.h"
#include "terrain.h"

#define VS_TREE_MAX  24000
#define VS_GRASS_MAX 32000
#define VS_ROCK_MAX   4000

typedef struct {
  vec3  pos;
  float scale;
  float rot;
  vec3  color;
} vs_instance;

/* One instanced layer: a mesh plus its instance list. */
typedef struct {
  vs_instance* items;
  int count;
  int cap;

  GLuint vao, vbo, ibo;
  int index_count;
  int two_sided;
} vs_layer;

typedef struct {
  vs_layer trees;
  vs_layer grass;
  vs_layer rocks;

  GLuint prog;
  GLuint ssbo_a, ssbo_b;

  vec2 center;
  int valid;
  uint32_t seed;
} vs_forest;

void vs_forest_init(vs_forest* f, uint32_t seed);
void vs_forest_shutdown(vs_forest* f);

/* Rebuild the instance sets around `eye` if the camera has moved enough. */
void vs_forest_update(vs_forest* f, const vs_terrain* t, vec3 eye);

/* Upload and draw each layer. Call between terrain draw and the lighting pass. */
void vs_forest_draw(vs_forest* f);

#endif
