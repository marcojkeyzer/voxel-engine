#version 300 es
precision highp float;

uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec2 uResolution;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uTime;
uniform float uCloudCover;
uniform float uCloudSpeed;

out vec4 fragColor;

#include "common.glsl"

void main() {
  vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  vec4 nearP = uInvViewProj * vec4(ndc, -1.0, 1.0);
  vec4 farP = uInvViewProj * vec4(ndc, 1.0, 1.0);
  vec3 rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);

  vec3 col = skyColor(rd, uSunDir, uSunColor, uSunIntensity, uTime * uCloudSpeed, uCloudCover, uCamPos);
  fragColor = vec4(col, 1.0);
}
