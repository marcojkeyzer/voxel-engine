/* Voxelscape native core: math, utilities, dynamic arrays. */
#ifndef VS_CORE_H
#define VS_CORE_H

#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include <stdbool.h>

#define VS_PI 3.14159265358979323846f
#define VS_TAU 6.28318530717958647692f
#define VS_DEG (VS_PI / 180.0f)

static inline float vs_clampf(float v, float a, float b) { return v < a ? a : (v > b ? b : v); }
static inline double vs_clampd(double v, double a, double b) { return v < a ? a : (v > b ? b : v); }
static inline int vs_clampi(int v, int a, int b) { return v < a ? a : (v > b ? b : v); }
static inline float vs_lerpf(float a, float b, float t) { return a + (b - a) * t; }
static inline float vs_smoothstep(float e0, float e1, float x) {
  float t = vs_clampf((x - e0) / (e1 - e0), 0.0f, 1.0f);
  return t * t * (3.0f - 2.0f * t);
}
static inline float vs_saturate(float v) { return vs_clampf(v, 0.0f, 1.0f); }
static inline float vs_mix(float a, float b, float t) { return a + (b - a) * t; }
static inline uint32_t vs_hash_u32(uint32_t x) {
  x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16;
  return x;
}
static inline uint32_t vs_hash2(int x, int y, uint32_t seed) {
  return vs_hash_u32((uint32_t)x * 0x9e3779b1u ^ (uint32_t)y * 0x85ebca77u ^ seed * 0xc2b2ae3du);
}
static inline float vs_hash01(uint32_t h) { return (float)(h >> 8) * (1.0f / 16777216.0f); }
/* Stable 0..1 hash for a 2D integer cell. */
static inline float vs_cell_rand(int x, int y, uint32_t seed) {
  return vs_hash01(vs_hash2(x, y, seed));
}

/* ------------------------------------------------------------------ vec2 */
typedef struct { float x, y; } vec2;
static inline vec2 v2(float x, float y) { vec2 r = { x, y }; return r; }
static inline vec2 v2add(vec2 a, vec2 b) { return v2(a.x + b.x, a.y + b.y); }
static inline vec2 v2sub(vec2 a, vec2 b) { return v2(a.x - b.x, a.y - b.y); }
static inline vec2 v2scale(vec2 a, float s) { return v2(a.x * s, a.y * s); }
static inline float v2dot(vec2 a, vec2 b) { return a.x * b.x + a.y * b.y; }
static inline float v2len(vec2 a) { return sqrtf(v2dot(a, a)); }
static inline vec2 v2norm(vec2 a) { float l = v2len(a); return l > 1e-8f ? v2scale(a, 1.0f / l) : v2(0, 0); }

/* ------------------------------------------------------------------ vec3 */
typedef struct { float x, y, z; } vec3;
static inline vec3 v3(float x, float y, float z) { vec3 r = { x, y, z }; return r; }
static inline vec3 v3s(float s) { return v3(s, s, s); }
static inline vec3 v3add(vec3 a, vec3 b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
static inline vec3 v3sub(vec3 a, vec3 b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
static inline vec3 v3mul(vec3 a, vec3 b) { return v3(a.x * b.x, a.y * b.y, a.z * b.z); }
static inline vec3 v3scale(vec3 a, float s) { return v3(a.x * s, a.y * s, a.z * s); }
static inline vec3 v3neg(vec3 a) { return v3(-a.x, -a.y, -a.z); }
static inline float v3dot(vec3 a, vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline vec3 v3cross(vec3 a, vec3 b) {
  return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
static inline float v3len(vec3 a) { return sqrtf(v3dot(a, a)); }
static inline float v3len2(vec3 a) { return v3dot(a, a); }
static inline vec3 v3norm(vec3 a) { float l = v3len(a); return l > 1e-9f ? v3scale(a, 1.0f / l) : v3(0, 0, 0); }
static inline vec3 v3lerp(vec3 a, vec3 b, float t) { return v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
static inline vec3 v3reflect(vec3 d, vec3 n) { return v3sub(d, v3scale(n, 2.0f * v3dot(d, n))); }
static inline vec3 v3max(vec3 a, vec3 b) { return v3(fmaxf(a.x, b.x), fmaxf(a.y, b.y), fmaxf(a.z, b.z)); }
static inline vec3 v3min(vec3 a, vec3 b) { return v3(fminf(a.x, b.x), fminf(a.y, b.y), fminf(a.z, b.z)); }
static inline vec3 v3exp(vec3 a) { return v3(expf(a.x), expf(a.y), expf(a.z)); }
static inline vec3 v3abs(vec3 a) { return v3(fabsf(a.x), fabsf(a.y), fabsf(a.z)); }

/* ------------------------------------------------------------------ vec4 */
typedef struct { float x, y, z, w; } vec4;
static inline vec4 v4(float x, float y, float z, float w) { vec4 r = { x, y, z, w }; return r; }
static inline vec4 v4_from3(vec3 a, float w) { return v4(a.x, a.y, a.z, w); }
static inline vec3 v4_xyz(vec4 a) { return v3(a.x, a.y, a.z); }

/* ------------------------------------------------------------------ mat4 (column major) */
typedef struct { float m[16]; } mat4;
static inline mat4 m4_identity(void) {
  mat4 r = { { 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1 } };
  return r;
}
static inline mat4 m4_mul(mat4 a, mat4 b) {
  mat4 r;
  for (int c = 0; c < 4; c++) {
    for (int rw = 0; rw < 4; rw++) {
      r.m[c * 4 + rw] = a.m[0 * 4 + rw] * b.m[c * 4 + 0] + a.m[1 * 4 + rw] * b.m[c * 4 + 1] +
                         a.m[2 * 4 + rw] * b.m[c * 4 + 2] + a.m[3 * 4 + rw] * b.m[c * 4 + 3];
    }
  }
  return r;
}
static inline mat4 m4_perspective(float fovy, float aspect, float zn, float zf) {
  float f = 1.0f / tanf(fovy * 0.5f);
  mat4 r = { { 0 } };
  r.m[0] = f / aspect;
  r.m[5] = f;
  r.m[10] = (zf + zn) / (zn - zf);
  r.m[11] = -1.0f;
  r.m[14] = (2.0f * zf * zn) / (zn - zf);
  return r;
}
static inline mat4 m4_ortho(float l, float r_, float b, float t, float zn, float zf) {
  mat4 r = { { 0 } };
  r.m[0] = 2.0f / (r_ - l);
  r.m[5] = 2.0f / (t - b);
  r.m[10] = -2.0f / (zf - zn);
  r.m[12] = -(r_ + l) / (r_ - l);
  r.m[13] = -(t + b) / (t - b);
  r.m[14] = -(zf + zn) / (zf - zn);
  r.m[15] = 1.0f;
  return r;
}
static inline mat4 m4_look_at(vec3 eye, vec3 center, vec3 up) {
  vec3 f = v3norm(v3sub(center, eye));
  vec3 s = v3norm(v3cross(f, up));
  vec3 u = v3cross(s, f);
  mat4 r = { { 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1 } };
  r.m[0] = s.x; r.m[4] = s.y; r.m[8] = s.z;
  r.m[1] = u.x; r.m[5] = u.y; r.m[9] = u.z;
  r.m[2] = -f.x; r.m[6] = -f.y; r.m[10] = -f.z;
  r.m[12] = -v3dot(s, eye);
  r.m[13] = -v3dot(u, eye);
  r.m[14] = v3dot(f, eye);
  return r;
}
static inline mat4 m4_translate(vec3 t) {
  mat4 r = m4_identity();
  r.m[12] = t.x; r.m[13] = t.y; r.m[14] = t.z;
  return r;
}
static inline mat4 m4_scale(vec3 s) {
  mat4 r = m4_identity();
  r.m[0] = s.x; r.m[5] = s.y; r.m[10] = s.z;
  return r;
}
static inline mat4 m4_rotate_y(float a) {
  float c = cosf(a), s = sinf(a);
  mat4 r = m4_identity();
  r.m[0] = c; r.m[2] = -s; r.m[8] = s; r.m[10] = c;
  return r;
}
static inline mat4 m4_rotate_x(float a) {
  float c = cosf(a), s = sinf(a);
  mat4 r = m4_identity();
  r.m[5] = c; r.m[6] = s; r.m[9] = -s; r.m[10] = c;
  return r;
}
static inline mat4 m4_rotate_z(float a) {
  float c = cosf(a), s = sinf(a);
  mat4 r = m4_identity();
  r.m[0] = c; r.m[1] = s; r.m[4] = -s; r.m[5] = c;
  return r;
}
static inline vec4 m4_mul_v4(mat4 a, vec4 v) {
  return v4(a.m[0] * v.x + a.m[4] * v.y + a.m[8] * v.z + a.m[12] * v.w,
            a.m[1] * v.x + a.m[5] * v.y + a.m[9] * v.z + a.m[13] * v.w,
            a.m[2] * v.x + a.m[6] * v.y + a.m[10] * v.z + a.m[14] * v.w,
            a.m[3] * v.x + a.m[7] * v.y + a.m[11] * v.z + a.m[15] * v.w);
}
static inline vec3 m4_mul_point(mat4 a, vec3 p) { vec4 r = m4_mul_v4(a, v4(p.x, p.y, p.z, 1.0f)); return v3(r.x, r.y, r.z); }
static inline vec3 m4_mul_dir(mat4 a, vec3 p) { vec4 r = m4_mul_v4(a, v4(p.x, p.y, p.z, 0.0f)); return v3(r.x, r.y, r.z); }

static inline mat4 m4_invert(mat4 m) {
  const float* a = m.m;
  float inv[16];
  inv[0] = a[5]*a[10]*a[15] - a[5]*a[11]*a[14] - a[9]*a[6]*a[15] + a[9]*a[7]*a[14] + a[13]*a[6]*a[11] - a[13]*a[7]*a[10];
  inv[4] = -a[4]*a[10]*a[15] + a[4]*a[11]*a[14] + a[8]*a[6]*a[15] - a[8]*a[7]*a[14] - a[12]*a[6]*a[11] + a[12]*a[7]*a[10];
  inv[8] = a[4]*a[9]*a[15] - a[4]*a[11]*a[13] - a[8]*a[5]*a[15] + a[8]*a[7]*a[13] + a[12]*a[5]*a[11] - a[12]*a[7]*a[9];
  inv[12] = -a[4]*a[9]*a[14] + a[4]*a[10]*a[13] + a[8]*a[5]*a[14] - a[8]*a[6]*a[13] - a[12]*a[5]*a[10] + a[12]*a[6]*a[9];
  inv[1] = -a[1]*a[10]*a[15] + a[1]*a[11]*a[14] + a[9]*a[2]*a[15] - a[9]*a[3]*a[14] - a[13]*a[2]*a[11] + a[13]*a[3]*a[10];
  inv[5] = a[0]*a[10]*a[15] - a[0]*a[11]*a[14] - a[8]*a[2]*a[15] + a[8]*a[3]*a[14] + a[12]*a[2]*a[11] - a[12]*a[3]*a[10];
  inv[9] = -a[0]*a[9]*a[15] + a[0]*a[11]*a[13] + a[8]*a[1]*a[15] - a[8]*a[3]*a[13] - a[12]*a[1]*a[11] + a[12]*a[3]*a[9];
  inv[13] = a[0]*a[9]*a[14] - a[0]*a[10]*a[13] - a[8]*a[1]*a[14] + a[8]*a[2]*a[13] + a[12]*a[1]*a[10] - a[12]*a[2]*a[9];
  inv[2] = a[1]*a[6]*a[15] - a[1]*a[7]*a[14] - a[5]*a[2]*a[15] + a[5]*a[3]*a[14] + a[13]*a[2]*a[7] - a[13]*a[3]*a[6];
  inv[6] = -a[0]*a[6]*a[15] + a[0]*a[7]*a[14] + a[4]*a[2]*a[15] - a[4]*a[3]*a[14] - a[12]*a[2]*a[7] + a[12]*a[3]*a[6];
  inv[10] = a[0]*a[5]*a[15] - a[0]*a[7]*a[13] - a[4]*a[1]*a[15] + a[4]*a[3]*a[13] + a[12]*a[1]*a[7] - a[12]*a[3]*a[5];
  inv[14] = -a[0]*a[5]*a[14] + a[0]*a[6]*a[13] + a[4]*a[1]*a[14] - a[4]*a[2]*a[13] - a[12]*a[1]*a[6] + a[12]*a[2]*a[5];
  inv[3] = -a[1]*a[6]*a[11] + a[1]*a[7]*a[10] + a[5]*a[2]*a[11] - a[5]*a[3]*a[10] - a[9]*a[2]*a[7] + a[9]*a[3]*a[6];
  inv[7] = a[0]*a[6]*a[11] - a[0]*a[7]*a[10] - a[4]*a[2]*a[11] + a[4]*a[3]*a[10] + a[8]*a[2]*a[7] - a[8]*a[3]*a[6];
  inv[11] = -a[0]*a[5]*a[11] + a[0]*a[7]*a[9] + a[4]*a[1]*a[11] - a[4]*a[3]*a[9] - a[8]*a[1]*a[7] + a[8]*a[3]*a[5];
  inv[15] = a[0]*a[5]*a[10] - a[0]*a[6]*a[9] - a[4]*a[1]*a[10] + a[4]*a[2]*a[9] + a[8]*a[1]*a[6] - a[8]*a[2]*a[5];
  float det = a[0]*inv[0] + a[1]*inv[4] + a[2]*inv[8] + a[3]*inv[12];
  mat4 r;
  if (fabsf(det) < 1e-20f) return m4_identity();
  det = 1.0f / det;
  for (int i = 0; i < 16; i++) r.m[i] = inv[i] * det;
  return r;
}

/* ------------------------------------------------------------ dynamic array */
#define VS_ARR(T) struct { T* data; int count; int cap; }
#define vs_arr_push(arr, value) do { \
  if ((arr).count >= (arr).cap) { \
    (arr).cap = (arr).cap ? (arr).cap * 2 : 16; \
    (arr).data = (T*)realloc((arr).data, (size_t)(arr).cap * sizeof(*(arr).data)); \
  } \
  (arr).data[(arr).count++] = (value); \
} while (0)
#define vs_arr_free(arr) do { free((arr).data); (arr).data = NULL; (arr).count = 0; (arr).cap = 0; } while (0)

/* Simple growable byte buffer for file loading. */
char* vs_read_file(const char* path, size_t* out_size);
double vs_now(void);

#endif
