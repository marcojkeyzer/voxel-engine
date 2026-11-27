#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vHeight;
in float vDist;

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
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.35));

  vec3 viewDir = normalize(uCamPos - vWorldPos);
  float ndl = max(dot(n, uSunDir), 0.0);
  float trans = pow(max(dot(-viewDir, uSunDir), 0.0), 2.0) * 0.65;
  float ao = mix(0.45, 1.0, vHeight);

  vec3 sun = uSunColor * uSunIntensity * (ndl + trans);
  vec3 amb = uSkyAmbient * (0.35 + 0.65 * n.y) * ao;
  vec3 col = vColor * (sun + amb);

  col *= mix(1.0, 0.70, cloudShadow(vWorldPos.xz, uTime * uCloudSpeed, uCloudCover));
  col += vColor * vHeight * 0.06;

  col = applyFog(col, vDist, normalize(vWorldPos - uCamPos), uSunDir, uSunColor, uSunIntensity, uFogDensity, uTime, uCloudCover, uCamPos);
  fragColor = vec4(col, 1.0);
}
