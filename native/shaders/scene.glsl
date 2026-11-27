/* Shared scene uniforms. Binding 0 for every pass. */
#ifndef VS_SCENE_GLSL
#define VS_SCENE_GLSL

layout(std140, binding = 0) uniform Scene {
  mat4 uViewProj;
  mat4 uView;
  mat4 uProj;
  mat4 uInvViewProj;
  mat4 uPrevViewProj;
  mat4 uShadowMat[4];

  vec4 uCamPos;        /* xyz, w = time */
  vec4 uSunDir;        /* xyz = direction to sun, w = intensity */
  vec4 uSunColor;      /* rgb, w = exposure */
  vec4 uSkyZenith;     /* rgb, w = cloud cover */
  vec4 uSkyHorizon;    /* rgb, w = cloud sharpness */
  vec4 uFog;           /* x = density, y = height falloff, z = base, w = scatter */
  vec4 uFogColor;      /* rgb, w = fog ambient */
  vec4 uWind;          /* xyz = direction, w = strength */
  vec4 uCascadeSplits; /* xyz = far distance of cascades 0..2 */
  vec4 uCascadeScale[4];
  vec4 uCascadeOffset[4];
  vec4 uViewport;      /* xy = size, zw = 1/size */
  vec4 uMisc;          /* x = lod scale, y = cloud time, z = wetness, w = frame */
  vec4 uAmbient;       /* rgb = sky ambient, w = ao strength */
  vec4 uPlayer;        /* xyz = player position, w = interaction strength */
  vec4 uEntity[8];     /* xyz = position, w = radius */
  vec4 uEntityStr[2];  /* x = strength */
  vec4 uGrade;         /* x = saturation, y = contrast, z = vignette, w = grain */
};

#define VS_PI 3.14159265359
#define VS_FAR 400000.0

float vs_saturate(float x) { return clamp(x, 0.0, 1.0); }
vec3 vs_saturate(vec3 x) { return clamp(x, vec3(0.0), vec3(1.0)); }

float vs_luminance(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

/* ACES filmic tonemap (Narkowicz approximation). */
vec3 vs_aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 vs_srgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

/* Reconstruct view/world position from a depth sample. */
vec3 vs_world_from_depth(vec2 uv, float depth) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 p = uInvViewProj * ndc;
  return p.xyz / p.w;
}

/* Interleaved gradient noise. */
float vs_ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

/* ------------------------------------------------------------ atmosphere */
/* Cheap analytic sky: Rayleigh + Mie single scattering with a warm horizon. */
vec3 vs_sky_radiance(vec3 dir, vec3 sunDir, float intensity) {
  float up = vs_saturate(dir.y);
  float mu = dot(dir, sunDir);

  /* Optical depth grows as the view ray gets closer to the horizon. */
  float airmass = 1.0 / (max(dir.y, 0.0) + 0.055);
  float sunAirmass = 1.0 / (max(sunDir.y, 0.0) + 0.055);

  /* Rayleigh scattering: blue overhead, pale at the horizon. */
  vec3 betaR = vec3(0.055, 0.135, 0.325);
  vec3 rayleigh = exp(-betaR * (airmass - 1.0) * 1.35);
  rayleigh = mix(vec3(0.55, 0.72, 1.0), vec3(1.0), pow(1.0 - up, 5.0));

  /* Mie forward scattering around the sun. */
  float g = 0.76;
  float phaseM = (1.0 - g * g) / (4.0 * VS_PI * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  float mie = phaseM * 0.35 * exp(-sunAirmass * 0.9);
  float sunGlow = pow(max(mu, 0.0), 8.0) * 0.55 + pow(max(mu, 0.0), 64.0) * 1.6;

  /* Warm the horizon near the sun. */
  float horizonWarm = pow(1.0 - up, 3.0) * pow(max(mu * 0.5 + 0.5, 0.0), 2.0);

  vec3 zenith = uSkyZenith.rgb;
  vec3 horizon = uSkyHorizon.rgb;
  vec3 col = mix(horizon, zenith, pow(up, 0.42));
  col *= rayleigh;
  col += uSunColor.rgb * (mie * 0.6 + sunGlow * 0.35) * intensity;
  col += vec3(1.0, 0.55, 0.25) * horizonWarm * 0.16 * intensity;

  /* Night sky: stars and a deep blue gradient. */
  float night = vs_saturate(1.0 - intensity * 2.2);
  col = mix(col, vec3(0.004, 0.008, 0.022) + zenith * 0.04, night);

  return col;
}

/* Sun disk with limb darkening. */
vec3 vs_sun_disk(vec3 dir, vec3 sunDir, float intensity) {
  float mu = dot(dir, sunDir);
  float r = acos(clamp(mu, -1.0, 1.0));
  float disk = smoothstep(0.0055, 0.0032, r);
  float limb = 1.0 - 0.35 * pow(vs_saturate(r / 0.0055), 2.0);
  return uSunColor.rgb * disk * limb * intensity * 22.0;
}

/* ---------------------------------------------------------------- clouds */
float vs_hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vs_vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = vs_hash12(i);
  float b = vs_hash12(i + vec2(1, 0));
  float c = vs_hash12(i + vec2(0, 1));
  float d = vs_hash12(i + vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float vs_fbm2(vec2 p, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < oct; i++) {
    s += a * vs_vnoise(p);
    n += a;
    p *= 2.03;
    p += vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / n;
}

/* Cloud layer sampled along a view ray. Returns premultiplied colour + alpha. */
vec4 vs_clouds(vec3 dir, vec3 sunDir, float time, float cover, float sharp) {
  if (dir.y < 0.005) return vec4(0.0);
  float t = 9000.0 / dir.y;
  vec2 p = dir.xz * t * 0.000045;
  vec2 wind = uWind.xz * time * 0.0009;
  float n = vs_fbm2(p * 1.6 + wind, 5);
  float n2 = vs_fbm2(p * 4.1 - wind * 1.7 + 13.0, 4);
  float d = n * 0.72 + n2 * 0.28;
  float cov = mix(0.42, 0.80, cover);
  float a = smoothstep(cov, cov + mix(0.42, 0.10, sharp), d);
  a *= smoothstep(0.0, 0.10, dir.y);
  if (a <= 0.001) return vec4(0.0);

  /* Fake self-shadowing: sample toward the sun. */
  vec2 sunOff = normalize(sunDir.xz + 1e-5) * 0.045;
  float lit = vs_fbm2(p * 2.2 + sunOff + wind, 3);
  float shade = smoothstep(0.25, 0.85, lit);

  vec3 bright = uSunColor.rgb * 1.5 + vec3(0.35, 0.42, 0.55) * 0.6;
  vec3 dark = vec3(0.30, 0.34, 0.42) * 0.7 + uSunColor.rgb * 0.12;
  vec3 col = mix(dark, bright, shade * 0.85 + 0.15);

  /* Silver lining toward the sun. */
  float mu = max(dot(dir, sunDir), 0.0);
  col += uSunColor.rgb * pow(mu, 12.0) * 0.9 * (1.0 - a);

  return vec4(col * a, a);
}

/* ---------------------------------------------------------------- fog */
/* Height fog with sun in-scattering. */
vec3 vs_apply_fog(vec3 color, vec3 worldPos, vec3 camPos, vec3 sunDir, float sunIntensity) {
  vec3 rd = worldPos - camPos;
  float dist = length(rd);
  vec3 dir = rd / max(dist, 1e-4);

  float density = uFog.x;
  float hf = uFog.y;
  float base = uFog.z;
  float avgY = 0.5 * (camPos.y + worldPos.y);
  float hFactor = exp(-max(avgY - base, 0.0) * hf);
  float fogAmount = 1.0 - exp(-dist * density * hFactor);

  /* Sun forward scattering in the fog. */
  float mu = max(dot(dir, sunDir), 0.0);
  float phase = 0.35 + 0.65 * pow(mu, 6.0);
  vec3 fogCol = uFogColor.rgb * (0.55 + 0.45 * pow(mu, 2.0));
  fogCol += uSunColor.rgb * sunIntensity * phase * uFog.w * 0.12;

  /* Aerial perspective: distant terrain desaturates toward the sky. */
  fogCol = mix(fogCol, vs_sky_radiance(dir, sunDir, sunIntensity) * 0.9, 0.35);

  return mix(color, fogCol, vs_saturate(fogAmount));
}

#endif
