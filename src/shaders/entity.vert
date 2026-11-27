#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aLeg;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uSpeed;
uniform float uPhase;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vDist;

#include "common.glsl"

void main() {
  vec3 p = aPos;
  if (aLeg > 0.5) {
    float legPhase = aLeg * 1.7 + uPhase;
    float angle = sin(uTime * (2.4 + uSpeed * 1.4) + legPhase) * 0.42 * clamp(uSpeed, 0.0, 1.0);
    float y = p.y - 0.75;
    float c = cos(angle);
    float s = sin(angle);
    p.y = 0.75 + y * c - p.z * s;
    p.z = y * s + p.z * c;
  }

  vec4 world = uModel * vec4(p, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vDist = length(world.xyz - uCamPos);

  vec4 clip = uViewProj * world;
  clip.z = (logDepth(vDist) * 2.0 - 1.0) * clip.w;
  gl_Position = clip;
}
