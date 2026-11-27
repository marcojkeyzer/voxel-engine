#version 300 es
precision highp float;

layout(location = 0) in vec3 aLocal;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aPos;
layout(location = 3) in vec4 aParams; // angle, height, width, phase
layout(location = 4) in vec3 aColor;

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
uniform float uFadeStart;
uniform float uFadeEnd;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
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
  vec2 dir = normalize(d + vec2(0.0001));
  float vel = length(uPlayerVel.xz);
  vec2 velDir = vel > 0.01 ? normalize(uPlayerVel.xz) : vec2(0.0);
  push += (dir * 0.65 + velDir * 0.35) * infl * uPlayerStrength;

  for (int i = 0; i < 8; i++) {
    if (i >= uEntityCount) break;
    vec2 ed = xz - uEntityPos[i].xz;
    float edist = length(ed);
    float einfl = 1.0 - smoothstep(0.0, uEntityRadius[i], edist);
    push += normalize(ed + vec2(0.0001)) * einfl * uEntityStrength[i];
  }
  return push;
}

void main() {
  float angle = aParams.x;
  float height = aParams.y;
  float width = aParams.z;
  float phase = aParams.w;

  float c = cos(angle);
  float s = sin(angle);
  vec3 local = vec3(aLocal.x * width, aLocal.y * height, aLocal.z * width);
  vec3 p = vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);

  vec3 base = aPos;
  float hf = clamp(aLocal.y, 0.0, 1.0);
  float bend = hf * hf;

  vec2 wf = windField(base.xz, uTime * uWindSpeed);
  float flutter = sin(uTime * 2.7 + phase + base.x * 0.31 + base.z * 0.17) * 0.08;
  vec2 push = interactionPush(base.xz);
  vec2 offset = wf * (bend * height) + push * (bend * height) + vec2(flutter * bend * height, 0.0);

  vec3 world = base + p + vec3(offset.x, 0.0, offset.y);
  float dist = length(world - uCamPos);
  float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dist);
  world = base + (world - base) * fade;

  vWorldPos = world;
  vNormal = normalize(vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c));
  vColor = aColor;
  vHeight = hf;
  vDist = dist;

  vec4 clip = uViewProj * vec4(world, 1.0);
  clip.z = (logDepth(dist) * 2.0 - 1.0) * clip.w;
  gl_Position = clip;
}
