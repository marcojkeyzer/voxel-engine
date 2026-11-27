#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUv;
in float vHeight;
in float vDist;

uniform sampler2D uLeaf;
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
  vec4 leaf = texture(uLeaf, vUv);
  float threshold = mix(0.42, 0.62, smoothstep(350.0, 2600.0, vDist));
  if (leaf.a < threshold) discard;

  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 viewDir = normalize(uCamPos - vWorldPos);

  vec3 albedo = leaf.rgb * vColor * 2.4;
  float ndl = max(dot(n, uSunDir), 0.0);
  float trans = pow(max(dot(-viewDir, uSunDir), 0.0), 2.2) * 0.55;
  float ao = mix(0.62, 1.0, vHeight);

  vec3 sun = uSunColor * uSunIntensity * (ndl + trans);
  vec3 amb = uSkyAmbient * (0.36 + 0.64 * n.y) * ao;
  vec3 col = albedo * (sun + amb);

  col *= mix(1.0, 0.70, cloudShadow(vWorldPos.xz, uTime * uCloudSpeed, uCloudCover));
  col = applyFog(col, vDist, normalize(vWorldPos - uCamPos), uSunDir, uSunColor, uSunIntensity, uFogDensity, uTime, uCloudCover, uCamPos);
  fragColor = vec4(col, 1.0);
}
