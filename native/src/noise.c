#include "noise.h"

static const float kGrad[8][2] = {
  {  1.0f,  0.0f }, { -1.0f,  0.0f }, {  0.0f,  1.0f }, {  0.0f, -1.0f },
  {  0.70710678f,  0.70710678f }, { -0.70710678f,  0.70710678f },
  {  0.70710678f, -0.70710678f }, { -0.70710678f, -0.70710678f },
};

static inline float fade(float t) { return t * t * t * (t * (t * 6.0f - 15.0f) + 10.0f); }

void vs_noise_init(vs_noise* n, uint32_t seed) {
  uint8_t perm[256];
  for (int i = 0; i < 256; i++) perm[i] = (uint8_t)i;
  uint32_t s = seed ? seed : 1u;
  for (int i = 255; i > 0; i--) {
    s ^= s << 13; s ^= s >> 17; s ^= s << 5;
    uint32_t j = s % (uint32_t)(i + 1);
    uint8_t tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
  }
  for (int i = 0; i < 512; i++) n->perm[i] = perm[i & 255];
  n->seed = seed;
}

float vs_noise2(const vs_noise* n, float x, float y) {
  float fx = floorf(x), fy = floorf(y);
  int xi = ((int)fx) & 255, yi = ((int)fy) & 255;
  float xf = x - fx, yf = y - fy;
  float u = fade(xf), v = fade(yf);
  const uint8_t* p = n->perm;
  uint32_t aa = p[p[xi] + yi];
  uint32_t ba = p[p[xi + 1] + yi];
  uint32_t ab = p[p[xi] + yi + 1];
  uint32_t bb = p[p[xi + 1] + yi + 1];
  const float* g0 = kGrad[aa & 7];
  const float* g1 = kGrad[ba & 7];
  const float* g2 = kGrad[ab & 7];
  const float* g3 = kGrad[bb & 7];
  float x1 = vs_lerpf(g0[0] * xf + g0[1] * yf, g1[0] * (xf - 1.0f) + g1[1] * yf, u);
  float x2 = vs_lerpf(g2[0] * xf + g2[1] * (yf - 1.0f), g3[0] * (xf - 1.0f) + g3[1] * (yf - 1.0f), u);
  return vs_lerpf(x1, x2, v);
}

float vs_fbm(const vs_noise* n, float x, float y, int octaves) {
  float amp = 0.5f, freq = 1.0f, sum = 0.0f, norm = 0.0f;
  for (int i = 0; i < octaves; i++) {
    sum += amp * vs_noise2(n, x * freq, y * freq);
    norm += amp;
    freq *= 2.0f;
    amp *= 0.5f;
  }
  return sum / norm;
}

float vs_ridged(const vs_noise* n, float x, float y, int octaves) {
  float amp = 0.5f, freq = 1.0f, sum = 0.0f, norm = 0.0f;
  for (int i = 0; i < octaves; i++) {
    float v = 1.0f - fabsf(vs_noise2(n, x * freq, y * freq));
    v *= v;
    sum += amp * v;
    norm += amp;
    freq *= 2.0f;
    amp *= 0.5f;
  }
  return sum / norm;
}

float vs_land_height(const vs_noise* n, float x, float z) {
  float wx = x + 1050.0f * vs_noise2(n, x * 0.00017f + 11.3f, z * 0.00017f - 7.1f);
  float wz = z + 1050.0f * vs_noise2(n, x * 0.00017f - 5.9f, z * 0.00017f + 3.7f);

  float cont = vs_fbm(n, wx * 0.000052f, wz * 0.000052f, 6);
  float contMask = vs_smoothstep(-0.28f, 0.34f, cont);

  float mount = vs_ridged(n, wx * 0.000125f + 4.2f, wz * 0.000125f - 2.7f, 7);
  float mountFine = vs_ridged(n, wx * 0.00042f - 9.4f, wz * 0.00042f + 6.1f, 5);
  float mountMask = vs_smoothstep(0.20f, 0.68f,
      vs_fbm(n, wx * 0.000085f - 8.0f, wz * 0.000085f + 2.0f, 4) * 0.5f + 0.5f);

  /* Mountains: ridged multifractal. The mask is sharpened so ranges are
     localised and read as real massifs rather than a uniform bumpy field. */
  float mm = vs_smoothstep(0.28f, 0.62f, mountMask);
  float mountains = (mount * 0.74f + mountFine * 0.26f) * mm;
  /* Peaks reach ~2.1 km; the -0.26*mm term keeps valley floors low so the
     vertical relief between river and summit is dramatic. */
  float h = -150.0f + contMask * 300.0f + (mountains - 0.26f * mm) * 2600.0f;

  h += vs_fbm(n, wx * 0.00088f, wz * 0.00088f, 6) * 42.0f * vs_smoothstep(0.04f, 0.46f, contMask);

  float river = fabsf(vs_fbm(n, wx * 0.00034f + 21.0f, wz * 0.00034f - 13.0f, 4));
  h -= (1.0f - vs_smoothstep(0.0f, 0.13f, river)) * 26.0f;

  h += vs_fbm(n, x * 0.0058f, z * 0.0058f, 4) * 2.8f;
  h += vs_fbm(n, x * 0.027f, z * 0.027f, 3) * 0.65f;
  return h;
}

float vs_terrain_detail(const vs_noise* n, float x, float z) {
  return vs_fbm(n, x * 0.11f, z * 0.11f, 3) * 0.32f + vs_fbm(n, x * 0.31f, z * 0.31f, 2) * 0.09f;
}
