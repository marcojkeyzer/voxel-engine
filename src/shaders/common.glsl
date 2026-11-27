// ---------------------------------------------------------------------------
// Shared math, noise, sky, clouds, fog and depth helpers.
// ---------------------------------------------------------------------------
const float PI = 3.14159265359;
const float TAU = 6.28318530718;

uniform float uNear;
uniform float uFar;

float saturate(float x) { return clamp(x, 0.0, 1.0); }
vec3 saturate(vec3 x) { return clamp(x, vec3(0.0), vec3(1.0)); }

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    sum += amp * valueNoise2(p);
    norm += amp;
    p = rot * p * 2.03 + vec2(7.1, -3.7);
    amp *= 0.5;
  }
  return sum / max(norm, 0.0001);
}

float ridged2(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    float n = 1.0 - abs(valueNoise2(p) * 2.0 - 1.0);
    n *= n;
    sum += amp * n;
    norm += amp;
    p = rot * p * 2.07 + vec2(-4.3, 9.2);
    amp *= 0.5;
  }
  return sum / max(norm, 0.0001);
}

float luminance(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float logDepth(float dist) {
  return clamp(log2(max(dist, 0.02) / uNear) / log2(uFar / uNear), 0.0, 1.0);
}

// ---------------------------------------------------------------------------
// Clouds
// ---------------------------------------------------------------------------
float cloudDensity(vec2 xz, float time, float cloudCover) {
  vec2 p = xz * 0.00013 + vec2(time * 0.0022, time * 0.0011);
  float n = fbm2(p, 5);
  n += 0.28 * fbm2(p * 2.6 - vec2(time * 0.0035, 0.0), 3);
  n = n / 1.28;
  float d = smoothstep(0.47, 0.72, n);
  return d * cloudCover;
}

float cloudShadow(vec2 xz, float time, float cloudCover) {
  return 1.0 - 0.42 * cloudDensity(xz + vec2(1700.0, -900.0), time, cloudCover);
}

vec4 cloudLayer(vec3 ro, vec3 rd, vec3 sunDir, vec3 sunColor, float sunIntensity, float time, float cloudCover) {
  if (rd.y < 0.012) return vec4(0.0);
  float t = (1800.0 - ro.y) / rd.y;
  if (t < 0.0 || t > 40000.0) return vec4(0.0);
  vec2 p = ro.xz + rd.xz * t;
  float d = cloudDensity(p, time, cloudCover);
  if (d <= 0.001) return vec4(0.0);
  float d2 = cloudDensity(p + sunDir.xz * 250.0, time, cloudCover);
  float lit = clamp(1.0 - d2 * 1.35, 0.0, 1.0);
  vec3 cloudCol = mix(vec3(0.28, 0.32, 0.38), vec3(1.0, 0.97, 0.91), lit);
  cloudCol *= 0.72 + 0.38 * sunColor * sunIntensity;
  float fade = smoothstep(0.012, 0.09, rd.y) * (1.0 - smoothstep(12000.0, 40000.0, t));
  return vec4(cloudCol, d * fade * 0.94);
}

vec3 starField(vec3 rd, float time) {
  vec3 p = rd * 230.0;
  vec3 id = floor(p);
  vec3 f = fract(p);
  float h = hash13(id);
  if (h < 0.985) return vec3(0.0);
  vec3 center = vec3(hash13(id + 1.0), hash13(id + 2.0), hash13(id + 3.0));
  float d = length(f - center);
  float tw = 0.55 + 0.45 * sin(time * 2.1 + h * 40.0);
  return vec3(0.78, 0.88, 1.0) * 1.0 - smoothstep(0.0, 0.14, d) * tw * 2.2;
}

// ---------------------------------------------------------------------------
// Sky
// ---------------------------------------------------------------------------
vec3 skyColor(vec3 rd, vec3 sunDir, vec3 sunColor, float sunIntensity, float time, float cloudCover, vec3 camPos) {
  float sun = max(dot(rd, sunDir), 0.0);
  float day = smoothstep(-0.13, 0.28, sunDir.y);
  float up = clamp(rd.y, -0.15, 1.0);

  vec3 zenith = mix(vec3(0.012, 0.022, 0.055), vec3(0.075, 0.235, 0.60), day);
  vec3 horizon = mix(vec3(0.035, 0.055, 0.10), vec3(0.52, 0.67, 0.90), day);

  vec3 col = mix(horizon, zenith, pow(clamp(up, 0.0, 1.0), 0.56));

  // Warm sunset band.
  float sunset = (1.0 - smoothstep(-0.06, 0.28, sunDir.y)) * smoothstep(-0.28, 0.02, sunDir.y);
  col = mix(col, vec3(0.95, 0.40, 0.15), sunset * 0.58 * (0.45 + 0.55 * sun));

  // Sun scattering and disk.
  col += sunColor * sunIntensity * (pow(sun, 8.0) * 0.42 + pow(sun, 2.0) * 0.09);
  col += sunColor * sunIntensity * smoothstep(0.99955, 0.99990, sun) * 26.0;

  // Clouds.
  vec4 cl = cloudLayer(camPos, rd, sunDir, sunColor, sunIntensity, time, cloudCover);
  col = mix(col, cl.rgb, cl.a);

  // Stars at night.
  float night = 1.0 - smoothstep(-0.22, 0.02, sunDir.y);
  if (night > 0.01 && rd.y > -0.02) {
    col += starField(rd, time) * night * 0.9;
  }

  // Dark haze below the horizon.
  col = mix(col, vec3(0.025, 0.035, 0.045), (1.0 - smoothstep(-0.18, 0.0, rd.y)) * 0.75);
  return col;
}

vec3 applyFog(vec3 col, float dist, vec3 rd, vec3 sunDir, vec3 sunColor, float sunIntensity, float fogDensity, float time, float cloudCover, vec3 camPos) {
  float f = 1.0 - exp(-dist * fogDensity);
  vec3 fogDir = normalize(vec3(rd.x, 0.02, rd.z));
  vec3 fogCol = skyColor(fogDir, sunDir, sunColor, sunIntensity, time, cloudCover, camPos);
  fogCol += sunColor * sunIntensity * pow(max(dot(fogDir, sunDir), 0.0), 8.0) * 0.28;
  return mix(col, fogCol, f);
}
