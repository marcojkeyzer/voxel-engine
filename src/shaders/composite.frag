#version 300 es
precision highp float;

uniform sampler2D uHDR;
uniform sampler2D uBloom;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uTime;
uniform float uVignette;
uniform float uSaturation;
uniform float uContrast;

out vec4 fragColor;

#include "common.glsl"

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 fxaa(vec2 uv) {
  vec3 rgbM = texture(uHDR, uv).rgb;
  vec3 rgbNW = texture(uHDR, uv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 rgbNE = texture(uHDR, uv + vec2(1.0, -1.0) * uTexel).rgb;
  vec3 rgbSW = texture(uHDR, uv + vec2(-1.0, 1.0) * uTexel).rgb;
  vec3 rgbSE = texture(uHDR, uv + vec2(1.0, 1.0) * uTexel).rgb;

  float lumaM = luminance(rgbM);
  float lumaNW = luminance(rgbNW);
  float lumaNE = luminance(rgbNE);
  float lumaSW = luminance(rgbSW);
  float lumaSE = luminance(rgbSE);

  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  float edge = lumaMax - lumaMin;
  if (edge < max(0.0312, lumaMax * 0.125)) return rgbM;

  vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y = ((lumaNW + lumaSW) - (lumaNE + lumaSE));
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uTexel;

  vec3 rgbA = 0.5 * (
    texture(uHDR, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture(uHDR, uv + dir * (2.0 / 3.0 - 0.5)).rgb
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture(uHDR, uv + dir * -0.5).rgb +
    texture(uHDR, uv + dir * 0.5).rgb
  );
  float lumaB = luminance(rgbB);
  if (lumaB < lumaMin || lumaB > lumaMax) return rgbA;
  return rgbB;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec3 col = fxaa(uv);

  vec3 bloom = texture(uBloom, uv).rgb;
  col += bloom * uBloomStrength;

  col *= uExposure;
  col = aces(col);

  // Saturation and contrast.
  float l = luminance(col);
  col = mix(vec3(l), col, uSaturation);
  col = (col - 0.5) * uContrast + 0.5;

  // Vignette.
  vec2 v = uv - 0.5;
  float vig = 1.0 - smoothstep(0.25, 0.95, length(v));
  col *= mix(1.0, vig, uVignette);

  // Subtle film grain.
  float grain = hash12(gl_FragCoord.xy + uTime * 91.7) - 0.5;
  col += grain * 0.012;

  col = max(col, 0.0);
  col = pow(col, vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
