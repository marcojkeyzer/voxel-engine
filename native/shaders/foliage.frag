#include "scene.glsl"
#include "noise.glsl"

in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec3 vMat;

layout(location = 0) out vec4 gAlbedo;   /* rgb = albedo, a = roughness */
layout(location = 1) out vec4 gNormal;   /* world normal, a = ao */

void main() {
  vec3 n = normalize(vNormal);

  /* Two-sided thin geometry: orient the shading normal toward the viewer
     instead of flipping on face winding. A grass blade's authored normal
     points up; flipping it on back faces would make half of every tuft dark. */
  vec3 toCam = uCamPos.xyz - vWorld;
  if (dot(n, toCam) < 0.0) n = -n;

  float dist = length(vWorld - uCamPos.xyz);
  float fade = 1.0 - smoothstep(20.0, 260.0, dist);

  /* Trunks (high roughness, low sway) stay smooth; leaves and blades get
     leaf-scale relief. */
  float detailAmt = smoothstep(0.83, 0.62, vMat.x);

  /* Break up perfectly smooth surfaces with detail noise. */
  vec3 q = vWorld * 2.2;
  float e = 0.06;
  float n0 = vs_fbm3(q, 2);
  vec3 grad = vec3(vs_fbm3(q + vec3(e, 0.0, 0.0), 2) - n0,
                  vs_fbm3(q + vec3(0.0, e, 0.0), 2) - n0,
                  vs_fbm3(q + vec3(0.0, 0.0, e), 2) - n0);
  grad -= n * dot(grad, n);
  n = normalize(n - grad * 2.4 * fade * detailAmt);

  float clump = vs_fbm3(vWorld * 0.6, 2);
  float leaf = vs_fbm3(vWorld * 4.0, 2);

  /* Canopy interiors read darker; the vertex colour already carries a vertical
     gradient, so this only adds local variation. */
  float ao = vMat.y * (0.85 + 0.15 * clump) * (0.90 + 0.10 * leaf);

  vec3 albedo = vColor * (0.84 + 0.32 * leaf) * (0.92 + 0.16 * clump);

  /* Fake leaf/grass translucency: strongly backlit foliage glows. The lighting
     pass only sees the G-buffer albedo, so bake a sun-facing boost here. */
  vec3 V = normalize(vWorld - uCamPos.xyz);
  float back = max(dot(V, normalize(uSunDir.xyz)), 0.0);
  albedo += vColor * (0.12 + 0.30 * back) * vMat.z * 0.35;
  /* Dead / dry leaf litter on the outer canopy. */
  albedo = mix(albedo, vec3(0.15, 0.12, 0.055), smoothstep(0.55, 0.95, leaf) * 0.30);

  gAlbedo = vec4(albedo, vMat.x);
  gNormal = vec4(n * 0.5 + 0.5, ao);
}
