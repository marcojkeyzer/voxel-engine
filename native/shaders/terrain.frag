#include "scene.glsl"
#include "noise.glsl"

in vec3 vWorld;
in vec3 vNormal;
in float vLod;
in float vDist;
in vec2 vXZ;
flat in uint vPage;

layout(location = 0) out vec4 gAlbedo;   /* rgb = albedo, a = roughness */
layout(location = 1) out vec4 gNormal;   /* rg = normal xy, b = material, a = ao */

/* Screen-space independent distance fade for micro detail. */
float detailFade(float d) {
  return 1.0 - smoothstep(40.0, 420.0, d);
}

void main() {
  vec3 n = normalize(vNormal);
  float d = vDist;

  /* ---- micro normal detail (rock, soil, grass clumps) ------------------- */
  /* Sampled as 3D noise so the relief stays isotropic on steep slopes; a 2D
     xz sample smears into long streaks at grazing angles. */
  float fade = detailFade(d);
  vec2 p = vWorld.xz;
  float slope = 1.0 - n.y;
  float rockness = smoothstep(0.25, 0.6, slope);

  vec3 wp = vWorld;
  float e = 0.45;
  float n0 = vs_fbm3(wp * 0.55, 2);
  vec3 grad = vec3(vs_fbm3(wp + vec3(e, 0.0, 0.0), 2) - n0,
                  vs_fbm3(wp + vec3(0.0, e, 0.0), 2) - n0,
                  vs_fbm3(wp + vec3(0.0, 0.0, e), 2) - n0);
  /* Gradients are in world space; remove the component along the surface so
     the perturbation only tilts the normal. */
  grad -= n * dot(grad, n);

  float n1 = vs_fbm3(wp * 2.7 + 13.0, 1);
  vec3 grad2 = vec3(vs_fbm3(wp * 2.7 + vec3(0.16, 0.0, 0.0) + 13.0, 1) - n1,
                    vs_fbm3(wp * 2.7 + vec3(0.0, 0.16, 0.0) + 13.0, 1) - n1,
                    vs_fbm3(wp * 2.7 + vec3(0.0, 0.0, 0.16) + 13.0, 1) - n1);
  grad2 -= n * dot(grad2, n);

  /* Keep the perturbation subtle: strong mid-frequency bumps read as ugly
     blotches under a low sun. */
  vec3 bump = grad * (0.55 + rockness * 1.1) + grad2 * 0.22;
  n = normalize(n - bump * fade * 0.55);

  /* ---- albedo ----------------------------------------------------------- */
  vec3 albedo = vs_biome_color(vWorld, n, smoothstep(60.0, 900.0, d));

  /* Wetness / moss darkening in flat, low areas. */
  float moss = smoothstep(0.75, 0.98, n.y) * (1.0 - smoothstep(0.0, 0.55, slope));
  albedo = mix(albedo, albedo * vec3(0.72, 0.86, 0.62), moss * 0.35);

  /* Rock strata: horizontal bedding planes, softened by xz variation so it
     does not read as a barcode on steep faces. */
  float strata = vs_fbm(vec2(vWorld.y * 0.22, vWorld.x * 0.02 + vWorld.z * 0.02), 2)
               * 0.7 + vs_fbm3(vWorld * 0.11, 2) * 0.3;
  albedo *= mix(1.0, 0.88 + 0.26 * strata, rockness * 0.45 * fade);

  /* Multi-scale ground variation: prevents the smooth plastic look. */
  float g1 = vs_fbm3(vWorld * 0.35, 2);
  float g2 = vs_fbm3(vWorld * 1.6, 2);
  float g3 = vs_fbm3(vWorld * 6.5, 1);
  albedo *= 1.0 + g1 * 0.16 + (g2 * 0.12 + g3 * 0.09) * fade;
  /* Dry patches / moss mottle. */
  albedo = mix(albedo, albedo * vec3(1.10f, 1.06f, 0.72f),
               smoothstep(0.35, 0.85, g1) * 0.30 * fade);

  float roughness = mix(0.92, 0.68, rockness);
  roughness = mix(roughness, 0.42, smoothstep(0.45, 0.95, strata) * rockness * 0.5);

  /* Snow is smoother. */
  float snow = smoothstep(uT2.y - 40.0, uT2.y + 90.0, vWorld.y) * (1.0 - smoothstep(0.35, 0.7, slope));
  roughness = mix(roughness, 0.35, snow);

  gAlbedo = vec4(albedo, roughness);
  gNormal = vec4(n * 0.5 + 0.5, 1.0);
}