/* GLSL mirror of src/noise.c. Must stay in sync. */
#ifndef VS_NOISE_GLSL
#define VS_NOISE_GLSL

/* NOTE: std140 gives arrays of scalars a 16-byte stride, so a plain
   `uint uPerm[512]` would only read every 4th entry correctly. Declaring the
   table as uvec4 keeps the layout tight (128 * 16 = 2048 bytes) and lets the
   CPU upload the permutation as a flat uint[512]. */
layout(std140, binding = 1) uniform NoisePerm {
  uvec4 uPerm[128];
};

uint perm_at(uint i) { return uPerm[i >> 2u][i & 3u]; }

layout(std140, binding = 2) uniform TerrainParams {
  vec4 uT;    /* x = voxel quant, y = sea level, z = lod scale, w = time */
  vec4 uT2;   /* x = grass line, y = snow line, z = rock slope, w = beach width */
};

const vec2 VS_GRAD[8] = vec2[8](
  vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
  vec2( 0.70710678,  0.70710678), vec2(-0.70710678,  0.70710678),
  vec2( 0.70710678, -0.70710678), vec2(-0.70710678, -0.70710678)
);

float vs_fade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }

float vs_perlin(vec2 p) {
  vec2 fl = floor(p);
  ivec2 i = ivec2(fl) & 255;
  vec2 f = p - fl;
  float u = vs_fade(f.x);
  float v = vs_fade(f.y);
  uint a = perm_at(perm_at(uint(i.x)) + uint(i.y));
  uint b = perm_at(perm_at(uint(i.x + 1)) + uint(i.y));
  uint c = perm_at(perm_at(uint(i.x)) + uint(i.y + 1));
  uint d = perm_at(perm_at(uint(i.x + 1)) + uint(i.y + 1));
  float x1 = mix(dot(VS_GRAD[a & 7u], f),
                dot(VS_GRAD[b & 7u], f - vec2(1.0, 0.0)), u);
  float x2 = mix(dot(VS_GRAD[c & 7u], f - vec2(0.0, 1.0)),
                dot(VS_GRAD[d & 7u], f - vec2(1.0, 1.0)), u);
  return mix(x1, x2, v);
}

float vs_fbm(vec2 p, int oct) {
  float amp = 0.5, freq = 1.0, sum = 0.0, norm = 0.0;
  for (int i = 0; i < oct; i++) {
    sum += amp * vs_perlin(p * freq);
    norm += amp;
    freq *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

/* 3D value noise. Used for surface detail so steep slopes get isotropic
   micro-relief instead of the stretched streaks a 2D xz sample produces at
   grazing angles. */
/* Cheap integer hash: no permutation-table lookups, so 3D detail stays
   affordable in the fragment shader. */
uint vs_hash_u(uint x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float vs_hash3(vec3 p) {
  ivec3 i = ivec3(floor(p));
  uint h = vs_hash_u(uint(i.x) * 0x9e3779b1u + uint(i.y) * 0x85ebca6bu + uint(i.z) * 0xc2b2ae35u);
  return float(h & 0xffffffu) * (1.0 / 16777215.0);
}

float vs_vnoise3(vec3 p) {
  vec3 fl = floor(p);
  vec3 f = p - fl;
  vec3 w = vec3(vs_fade(f.x), vs_fade(f.y), vs_fade(f.z));
  float n000 = vs_hash3(fl + vec3(0.0, 0.0, 0.0));
  float n100 = vs_hash3(fl + vec3(1.0, 0.0, 0.0));
  float n010 = vs_hash3(fl + vec3(0.0, 1.0, 0.0));
  float n110 = vs_hash3(fl + vec3(1.0, 1.0, 0.0));
  float n001 = vs_hash3(fl + vec3(0.0, 0.0, 1.0));
  float n101 = vs_hash3(fl + vec3(1.0, 0.0, 1.0));
  float n011 = vs_hash3(fl + vec3(0.0, 1.0, 1.0));
  float n111 = vs_hash3(fl + vec3(1.0, 1.0, 1.0));
  float x00 = mix(n000, n100, w.x);
  float x10 = mix(n010, n110, w.x);
  float x01 = mix(n001, n101, w.x);
  float x11 = mix(n011, n111, w.x);
  return mix(mix(x00, x10, w.y), mix(x01, x11, w.y), w.z) * 2.0 - 1.0;
}

float vs_fbm3(vec3 p, int oct) {
  float amp = 0.5, freq = 1.0, sum = 0.0, norm = 0.0;
  for (int i = 0; i < oct; i++) {
    sum += amp * vs_vnoise3(p * freq);
    norm += amp;
    freq *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

float vs_ridged(vec2 p, int oct) {
  float amp = 0.5, freq = 1.0, sum = 0.0, norm = 0.0;
  for (int i = 0; i < oct; i++) {
    float v = 1.0 - abs(vs_perlin(p * freq));
    v *= v;
    sum += amp * v;
    norm += amp;
    freq *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

/* Landscape height in metres. Mirrors vs_land_height() in src/noise.c exactly. */
float vs_terrain_height(vec2 xz) {
  float x = xz.x, z = xz.y;
  float wx = x + 1050.0 * vs_perlin(vec2(x * 0.00017 + 11.3, z * 0.00017 - 7.1));
  float wz = z + 1050.0 * vs_perlin(vec2(x * 0.00017 - 5.9, z * 0.00017 + 3.7));

  float cont = vs_fbm(vec2(wx * 0.000052, wz * 0.000052), 6);
  float contMask = smoothstep(-0.28, 0.34, cont);

  float mount = vs_ridged(vec2(wx * 0.000125 + 4.2, wz * 0.000125 - 2.7), 7);
  float mountFine = vs_ridged(vec2(wx * 0.00042 - 9.4, wz * 0.00042 + 6.1), 5);
  float mountMask = smoothstep(0.20, 0.68,
      vs_fbm(vec2(wx * 0.000085 - 8.0, wz * 0.000085 + 2.0), 4) * 0.5 + 0.5);

  float mm = smoothstep(0.28, 0.62, mountMask);
  float mountains = (mount * 0.74 + mountFine * 0.26) * mm;
  float h = -150.0 + contMask * 300.0 + (mountains - 0.26 * mm) * 2600.0;

  h += vs_fbm(vec2(wx * 0.00088, wz * 0.00088), 6) * 42.0 * smoothstep(0.04, 0.46, contMask);

  float river = abs(vs_fbm(vec2(wx * 0.00034 + 21.0, wz * 0.00034 - 13.0), 4));
  h -= (1.0 - smoothstep(0.0, 0.13, river)) * 26.0;

  h += vs_fbm(vec2(x * 0.0058, z * 0.0058), 4) * 2.8;
  h += vs_fbm(vec2(x * 0.027, z * 0.027), 3) * 0.65;
  return h;
}

/* Fine surface detail (added as displacement + normal perturbation). */
float vs_terrain_detail(vec2 xz) {
  return vs_fbm(xz * 0.11, 3) * 0.32 + vs_fbm(xz * 0.31, 2) * 0.09;
}

/* --------------------------------------------------------------- biome */
vec3 vs_biome_color(vec3 p, vec3 n, float distFade) {
  float h = p.y;
  float slope = 1.0 - n.y;
  float sea = uT.y;

  /* Large scale variation so the ground is not a flat colour. */
  float v1 = vs_fbm(p.xz * 0.0009, 3);
  float v2 = vs_fbm(p.xz * 0.0042, 2);

  /* Grass: deep greens with warm dry patches. */
  vec3 grass = mix(vec3(0.075, 0.135, 0.040), vec3(0.155, 0.215, 0.070), v1 * 0.5 + 0.5);
  grass = mix(grass, vec3(0.235, 0.245, 0.105), smoothstep(0.25, 0.75, v2) * 0.45);

  /* Forest floor: darker, browner. */
  vec3 forest = vec3(0.055, 0.075, 0.030) * (0.8 + 0.4 * v2);

  /* Rock: grey-brown with strata. */
  vec3 rock = mix(vec3(0.155, 0.140, 0.120), vec3(0.235, 0.210, 0.180), v2 * 0.5 + 0.5);
  rock *= 0.85 + 0.3 * vs_fbm(p.xz * 0.02 + p.y * 0.05, 2);

  /* Sand / beach near the waterline. */
  vec3 sand = vec3(0.42, 0.37, 0.26) * (0.9 + 0.2 * v2);

  /* Snow on high, flat ground. */
  vec3 snow = vec3(0.78, 0.80, 0.84) * (0.92 + 0.12 * v2);

  float rockMask = smoothstep(0.30, 0.66, slope + v2 * 0.10);
  float beachMask = 1.0 - smoothstep(sea + 0.6, sea + 2.4, h);
  float snowMask = smoothstep(uT2.y - 60.0, uT2.y + 120.0, h) * (1.0 - smoothstep(0.55, 0.85, slope));
  float forestMask = smoothstep(0.0, 0.5, v1 + 0.25) * (1.0 - smoothstep(0.2, 0.55, slope));

  vec3 col = mix(grass, forest, forestMask * 0.65);
  col = mix(col, rock, rockMask);
  col = mix(col, sand, beachMask);
  col = mix(col, snow, snowMask);

  /* Lush lowland greens fade into greyer alpine tundra with height. */
  float alpine = smoothstep(900.0, 1500.0, h);
  col = mix(col, mix(rock * 0.9, vec3(0.16, 0.17, 0.10), 0.35), alpine * 0.55);

  /* Detail noise fades with distance: this is the "averaged blob" look. */
  float detail = 1.0 - distFade;
  float d1 = vs_fbm(p.xz * 0.16, 2);
  float d2 = vs_fbm(p.xz * 0.55, 2);
  col *= 1.0 + (d1 * 0.22 + d2 * 0.12) * detail;

  /* Sun-bleached tint and moisture variation. */
  col *= mix(vec3(1.0), vec3(1.06, 1.0, 0.88), smoothstep(0.2, 0.9, v1) * 0.4);

  return col;
}

#endif
