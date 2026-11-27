#include "scene.glsl"
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uHDR;
uniform vec2 uTexel;
uniform float uThreshold;

void main() {
  vec3 c = vec3(0.0);
  c += texture(uHDR, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uHDR, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uHDR, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uHDR, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25;
  float l = vs_luminance(c);
  float k = max(l - uThreshold, 0.0) / max(l, 1e-4);
  fragColor = vec4(c * k, 1.0);
}