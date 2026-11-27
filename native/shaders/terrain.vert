#include "scene.glsl"
#include "noise.glsl"

#define GRID 64u
#define VERTS 65u
#define PAGE_VERTS 4225u

struct DrawRec {
  vec4 originSize;  /* x = origin x, y = origin z, z = size, w = lod */
  vec4 params;      /* x = split start, y = split end, z = page, w = spacing */
  vec4 bounds;      /* x = minY, y = maxY, z = dist, w = unused */
};

layout(std430, binding = 3) readonly buffer Pool { float heights[]; };
layout(std430, binding = 4) readonly buffer Draws { DrawRec draws[]; };

uniform int uShadowPass;   /* -1 = camera, 0..3 = cascade index */

out vec3 vWorld;
out vec3 vNormal;
out float vLod;
out float vDist;
out vec2 vXZ;
flat out uint vPage;

void main() {
  DrawRec d = draws[gl_DrawID];

  uint vi = uint(gl_VertexID);
  uint base = uint(d.params.z) * PAGE_VERTS;
  uint gx = vi % VERTS;
  uint gz = vi / VERTS;

  float spacing = d.params.w;
  vec2 origin = d.originSize.xy;
  vec2 xz = origin + vec2(float(gx), float(gz)) * spacing;

  float h = heights[base + vi];

  /* --- CDLOD morph: blend toward the parent level's bilinear surface. ----- */
  float dist = length(vec3(xz.x, h, xz.y) - uCamPos.xyz);
  float k = smoothstep(d.params.x, d.params.y, dist);

  uint gx0 = gx & ~1u;
  uint gz0 = gz & ~1u;
  uint gx1 = min(gx0 + 2u, VERTS - 1u);
  uint gz1 = min(gz0 + 2u, VERTS - 1u);
  float h00 = heights[base + gz0 * VERTS + gx0];
  float h10 = heights[base + gz0 * VERTS + gx1];
  float h01 = heights[base + gz1 * VERTS + gx0];
  float h11 = heights[base + gz1 * VERTS + gx1];
  float fx = (gx & 1u) != 0u ? 1.0 : 0.0;
  float fz = (gz & 1u) != 0u ? 1.0 : 0.0;
  float hPar = mix(mix(h00, h10, fx), mix(h01, h11, fx), fz);
  float hm = mix(h, hPar, k);

  /* --- normal: blend fine gradient with the parent gradient --------------- */
  uint xL = gx > 0u ? gx - 1u : gx;
  uint xR = gx < GRID ? gx + 1u : gx;
  uint zD = gz > 0u ? gz - 1u : gz;
  uint zU = gz < GRID ? gz + 1u : gz;
  float hL = heights[base + gz * VERTS + xL];
  float hR = heights[base + gz * VERTS + xR];
  float hD = heights[base + zD * VERTS + gx];
  float hU = heights[base + zU * VERTS + gx];
  vec3 nFine = normalize(vec3(hL - hR, 2.0 * spacing, hD - hU));
  vec3 nPar = normalize(vec3(h00 - h10, 2.0 * spacing, h00 - h01));
  vec3 n = normalize(mix(nFine, nPar, k));

  vec3 world = vec3(xz.x, hm, xz.y);

  vWorld = world;
  vNormal = n;
  vLod = d.originSize.w;
  vDist = dist;
  vXZ = xz;
  vPage = uint(d.params.z);

  if (uShadowPass >= 0) {
    gl_Position = uShadowMat[uShadowPass] * vec4(world, 1.0);
  } else {
    gl_Position = uViewProj * vec4(world, 1.0);
  }
}