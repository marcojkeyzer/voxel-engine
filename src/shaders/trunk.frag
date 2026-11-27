#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUv;
in float vHeight;
in float vDist;

uniform sampler2D uBark;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uSkyAmbient;
uniform float uFogDensity;
uniform float uTime;
uniform float uCloudCover;
uniform float uCloudSpeed;

out vec4 fragColor;

#include "common.glsl"

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 bark = texture(uBark, vUv).rgb;
  vec3 albedo = bark * vColor;

  float ndl = max(dot(n, uSunDir), 0.0);
  float ao = mix(0.55, 1.0, vHeight);
  vec3 sun = uSunColor * uSunIntensity * ndl;
  vec3 amb = uSkyAmbient * (0.35 + 0.65 * n.y) * ao;
  vec3 col = albedo * (sun + amb);

  col *= mix(1.0, 0.72, cloudShadow(vWorldPos.xz, uTime * uCloudSpeed, uCloudCover));
  col = applyFog(col, vDist, normalize(vWorldPos - uCamPos), uSunDir, uSunColor, uSunIntensity, uFogDensity, uTime, uCloudCover, uCamPos);
  fragColor = vec4(col, 1.0);
}
