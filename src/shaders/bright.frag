#version 300 es
precision highp float;

uniform sampler2D uHDR;
uniform vec2 uTexel;
uniform float uThreshold;

out vec4 fragColor;

#include "common.glsl"

void main() {
  vec2 uv = gl_FragCoord.xy * uTexel;
  vec3 c = texture(uHDR, uv).rgb;
  float l = luminance(c);
  float k = max(l - uThreshold, 0.0) / max(l, 0.0001);
  fragColor = vec4(c * k, 1.0);
}
