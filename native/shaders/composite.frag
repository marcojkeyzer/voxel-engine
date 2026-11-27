#include "scene.glsl"
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uHDR;
uniform sampler2D uBloom;
uniform float uBloomStrength;

/* FXAA-lite: edge-directed 3-tap blend on the tonemapped image. */
vec3 fxaa(vec2 uv, vec3 c) {
  vec2 texel = 1.0 / uViewport.xy;
  float lM = vs_luminance(c);
  float lN = vs_luminance(texture(uHDR, uv + vec2(0.0, -texel.y)).rgb);
  float lS = vs_luminance(texture(uHDR, uv + vec2(0.0,  texel.y)).rgb);
  float lW = vs_luminance(texture(uHDR, uv + vec2(-texel.x, 0.0)).rgb);
  float lE = vs_luminance(texture(uHDR, uv + vec2( texel.x, 0.0)).rgb);
  float edge = (abs(lN - lS) + abs(lW - lE)) * 4.0;
  if (edge < 0.12) return c;
  vec2 dir = vec2(-(lN - lS) + (lW - lE), (lN - lS) + (lW - lE));
  dir = normalize(dir + 1e-5) * texel * 1.2;
  vec3 a = texture(uHDR, uv + dir).rgb;
  vec3 b = texture(uHDR, uv - dir).rgb;
  return mix(c, (a + b) * 0.5, vs_saturate(edge * 0.55));
}

void main() {
  vec3 hdr = texture(uHDR, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb;
  hdr += bloom * uBloomStrength;

  /* Exposure + filmic tonemap. */
  hdr *= uSunColor.w;
  hdr = vs_aces(hdr);

  /* Grade: saturation, contrast, warm highlights, cool shadows. */
  float l = vs_luminance(hdr);
  hdr = mix(vec3(l), hdr, uGrade.x);
  hdr = (hdr - 0.5) * uGrade.y + 0.5;
  hdr += vec3(0.012, 0.004, -0.010) * (1.0 - l);
  hdr = max(hdr, vec3(0.0));

  /* Vignette. */
  vec2 q = vUv - 0.5;
  float vig = 1.0 - dot(q, q) * uGrade.z;
  hdr *= vig;

  /* Grain. */
  float g = vs_hash12(vUv * uViewport.xy + uMisc.w * 13.7) - 0.5;
  hdr += g * uGrade.w;

  hdr = vs_srgb(hdr);
  fragColor = vec4(hdr, 1.0);
}