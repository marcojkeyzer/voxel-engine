#include "scene.glsl"

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D gDepth;
uniform sampler2D gAlbedo;
uniform sampler2D gNormal;
uniform sampler2DArrayShadow uShadow;

float shadow_lookup(vec3 world, vec3 n, int cascade) {
  /* Normal-offset the lookup to kill acne on the gently rolling terrain. */
  vec3 wp = world + n * 0.18;
  vec4 lp = uShadowMat[cascade] * vec4(wp, 1.0);
  vec3 proj = lp.xyz / lp.w;
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.001 || proj.x > 0.999 || proj.y < 0.001 || proj.y > 0.999 || proj.z > 0.999) return 1.0;
  float bias = 0.0012 * (1.0 + float(cascade) * 1.2);
  vec2 texel = 1.0 / vec2(textureSize(uShadow, 0).xy);
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y)) * texel * 1.35;
      sum += texture(uShadow, vec4(proj.xy + o, float(cascade), proj.z - bias));
    }
  }
  return sum / 9.0;
}

int pick_cascade(float viewZ) {
  if (viewZ < uCascadeSplits.x) return 0;
  if (viewZ < uCascadeSplits.y) return 1;
  if (viewZ < uCascadeSplits.z) return 2;
  return 3;
}

/* A cheap screen-space ambient occlusion from the depth buffer. */
float ssao(vec3 world, vec3 n, vec2 uv, float radius) {
  vec2 texel = 1.0 / uViewport.xy;
  float occ = 0.0;
  float wsum = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + 0.5) * 2.39996323;
    float r = sqrt((float(i) + 0.5) / 12.0);
    vec2 o = vec2(cos(a), sin(a)) * r * radius;
    vec2 suv = uv + o * texel * 2.0;
    float d = texture(gDepth, suv).r;
    if (d >= 1.0) continue;
    vec3 p = vs_world_from_depth(suv, d);
    vec3 v = p - world;
    float dist = length(v);
    if (dist < 1e-4) continue;
    float ndl = max(dot(n, v / dist), 0.0);
    float atten = 1.0 / (1.0 + dist * dist * 0.35);
    occ += ndl * atten;
    wsum += 1.0;
  }
  if (wsum <= 0.0) return 1.0;
  return vs_saturate(1.0 - occ / wsum * 2.4);
}

void main() {
  float depth = texture(gDepth, vUv).r;
  vec3 dir = normalize(mix(
    mix(vec3(-1.0, -1.0, -1.0), vec3(1.0, -1.0, -1.0), vUv.x),
    mix(vec3(-1.0, 1.0, -1.0), vec3(1.0, 1.0, -1.0), vUv.x), vUv.y));

  if (depth >= 0.999999) {
    /* ------------------------------------------------------------- sky ---- */
    vec3 sky = vs_sky_radiance(dir, uSunDir.xyz, uSunDir.w);
    sky += vs_sun_disk(dir, uSunDir.xyz, uSunDir.w);
    vec4 cl = vs_clouds(dir, uSunDir.xyz, uCamPos.w, uSkyZenith.w, uSkyHorizon.w);
    sky = mix(sky, cl.rgb, cl.a);
    /* Aerial perspective for the sky itself near the horizon. */
    fragColor = vec4(sky, 1.0);
    return;
  }

  vec3 world = vs_world_from_depth(vUv, depth);
  vec4 alb = texture(gAlbedo, vUv);
  vec4 nr = texture(gNormal, vUv);
  vec3 n = normalize(nr.xyz * 2.0 - 1.0);
  float rough = alb.a;

  vec3 V = normalize(uCamPos.xyz - world);
  vec3 L = uSunDir.xyz;
  float sunI = uSunDir.w;

  float viewZ = -(uView * vec4(world, 1.0)).z;
  int cascade = pick_cascade(viewZ);
  float shadow = shadow_lookup(world, n, cascade);

  /* ---- direct sun: Lambert + a little GGX specular --------------------- */
  float ndl = max(dot(n, L), 0.0);
  vec3 sun = uSunColor.rgb * sunI * ndl * shadow;

  vec3 H = normalize(L + V);
  float ndh = max(dot(n, H), 0.0);
  float spec = pow(ndh, mix(8.0, 220.0, 1.0 - rough)) * (1.0 - rough) * 0.35;
  sun += uSunColor.rgb * sunI * spec * shadow;

  /* ---- ambient: sky dome + bounced light ------------------------------- */
  float up = n.y * 0.5 + 0.5;
  vec3 skyAmb = vs_sky_radiance(vec3(0.0, 1.0, 0.0), L, sunI) * 0.55
             + vs_sky_radiance(vec3(0.0, 0.35, 0.0), L, sunI) * 0.45;
  vec3 amb = mix(uAmbient.rgb, skyAmb, 0.55);
  amb *= mix(0.55, 1.0, up);
  amb *= uAmbient.w;

  /* ---- screen-space ambient occlusion ---------------------------------- */
  float ao = 1.0;
  if (viewZ < 260.0) {
    float radius = mix(0.35, 0.02, vs_saturate(viewZ / 260.0));
    ao = ssao(world, n, vUv, radius);
    ao = mix(1.0, ao, 1.0 - smoothstep(120.0, 260.0, viewZ));
  }

  vec3 albedo = alb.rgb;
  vec3 col = albedo * (sun + amb * ao);

  /* ---- foliage translucency is handled by the foliage shader ----------- */

  /* ---- fog ------------------------------------------------------------- */
  col = vs_apply_fog(col, world, uCamPos.xyz, L, sunI);

  fragColor = vec4(col, 1.0);
}