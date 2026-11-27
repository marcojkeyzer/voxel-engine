/* Seeded 2D Perlin noise + the landscape height function.
 * The GLSL mirror of this lives in shaders/noise.glsl and must match exactly. */
#ifndef VS_NOISE_H
#define VS_NOISE_H

#include "core.h"

typedef struct {
  uint8_t perm[512];   /* uploaded to the GPU as a uint array */
  uint32_t seed;
} vs_noise;

void vs_noise_init(vs_noise* n, uint32_t seed);

float vs_noise2(const vs_noise* n, float x, float y);
float vs_fbm(const vs_noise* n, float x, float y, int octaves);
float vs_ridged(const vs_noise* n, float x, float y, int octaves);
float vs_land_height(const vs_noise* n, float x, float z);
float vs_terrain_detail(const vs_noise* n, float x, float z);

#endif
