#include "scene.glsl"

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec3 aMat;     /* roughness, ao, sway */

layout(std430, binding = 6) readonly buffer InstA { vec4 iA[]; };
layout(std430, binding = 7) readonly buffer InstB { vec4 iB[]; };

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec3 vMat;

void main() {
  vec4 A = iA[gl_InstanceID];   /* xyz = base, w = scale */
  vec4 B = iB[gl_InstanceID];   /* x = rotation, yzw = tint */

  float c = cos(B.x), s = sin(B.x);
  vec3 p = aPos * A.w;
  p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec3 n = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);

  /* Wind: displacement scales with height^2 so bases stay planted. */
  float hf = clamp(aPos.y, 0.0, 1.4);
  float t = uCamPos.w;
  vec2 wdir = normalize(uWind.xz + vec2(1e-4, 0.0));
  float gust = sin(t * 1.05 + A.x * 0.045 + A.z * 0.031) * 0.5 + 0.5;
  float flutter = sin(t * 3.7 + aPos.x * 9.0 + aPos.y * 6.0) * 0.25;
  float amp = aMat.z * A.w * hf * hf;
  p.xz += wdir * amp * (0.032 * gust + 0.005 * flutter) * uWind.w;

  vec3 world = A.xyz + p;
  vWorld = world;
  vNormal = normalize(n);
  vColor = aColor * B.yzw;
  vMat = aMat;

  gl_Position = uViewProj * vec4(world, 1.0);
}
