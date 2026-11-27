#version 300 es
precision highp float;

layout(location = 0) in vec3 aLocal;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aPos;
layout(location = 4) in vec4 aParams; // trunkHeight, trunkRadius, canopyRadius, rotation
layout(location = 5) in vec3 aColor;

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform vec3 uWindDir;
uniform float uWindStrength;
uniform float uWindSpeed;
uniform float uGustiness;
uniform vec3 uPlayerPos;
uniform vec3 uPlayerVel;
uniform float uPlayerRadius;
uniform float uPlayerStrength;
uniform vec3 uEntityPos[8];
uniform float uEntityRadius[8];
uniform float uEntityStrength[8];
uniform int uEntityCount;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUv;
out float vHeight;
out float vDist;

#include "common.glsl"

vec2 windField(vec2 xz, float t) {
  float n = valueNoise2(xz * 0.018 + vec2(t * 0.060, -t * 0.040));
  float n2 = valueNoise2(xz * 0.055 - vec2(t * 0.090, t * 0.060));
  float gust = mix(1.0, n * 0.75 + n2 * 0.45, uGustiness);
  float wave = sin(dot(xz, vec2(0.035, 0.022)) + t * 0.9) * 0.5 + 0.5;
  return uWindDir.xz * uWindStrength * gust * (0.35 + 0.65 * wave);
}

vec2 interactionPush(vec2 xz) {
  vec2 push = vec2(0.0);
  vec2 d = xz - uPlayerPos.xz;
  float dist = length(d);
  float infl = 1.0 - smoothstep(0.0, uPlayerRadius, dist);
  push += normalize(d + vec2(0.0001)) * infl * uPlayerStrength * 0.5;

  for (int i = 0; i < 8; i++) {
    if (i >= uEntityCount) break;
    vec2 ed = xz - uEntityPos[i].xz;
    float edist = length(ed);
    float einfl = 1.0 - smoothstep(0.0, uEntityRadius[i], edist);
    push += normalize(ed + vec2(0.0001)) * einfl * uEntityStrength[i] * 0.5;
  }
  return push;
}

void main() {
  float trunkHeight = aParams.x;
  float canopyRadius = aParams.z;
  float angle = aParams.w;

  float c = cos(angle);
  float s = sin(angle);

  vec3 local = aLocal * canopyRadius;
  vec3 p = vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);

  vec3 center = aPos + vec3(0.0, trunkHeight + canopyRadius * 0.70, 0.0);
  float hf = clamp((aLocal.y + 1.0) * 0.5, 0.0, 1.0);

  vec2 wf = windField(aPos.xz, uTime * uWindSpeed);
  vec2 push = interactionPush(aPos.xz);
  float sway = (0.35 + 0.65 * hf) * canopyRadius * 0.22;
  float flutter = sin(uTime * 3.1 + aPos.x * 0.21 + aPos.z * 0.13 + aLocal.y * 2.0) * canopyRadius * 0.035;

  vec3 world = center + p + vec3((wf.x + push.x) * sway + flutter, (wf.y + push.y) * sway * 0.12, (wf.y + push.y) * sway);

  vWorldPos = world;
  vNormal = normalize(vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c));
  vColor = aColor;
  vUv = aUv;
  vHeight = hf;
  vDist = length(world - uCamPos);

  vec4 clip = uViewProj * vec4(world, 1.0);
  clip.z = (logDepth(vDist) * 2.0 - 1.0) * clip.w;
  gl_Position = clip;
}
