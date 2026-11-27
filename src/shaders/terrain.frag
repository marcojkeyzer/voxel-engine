#version 300 es
precision highp float;
precision highp sampler2D;

uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec2 uResolution;

uniform sampler2D uHeight;
uniform sampler2D uHeightMax;
uniform float uWorldSize;
uniform float uHeightSize;
uniform float uSeaLevel;
uniform float uVoxelSize;
uniform float uMaxDist;
uniform float uPixelAngle;
uniform float uTime;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uSkyAmbient;
uniform float uFogDensity;
uniform float uCloudCover;
uniform float uCloudSpeed;
uniform float uMaxTerrainHeight;
uniform float uMinTerrainHeight;
uniform int uShadows;

out vec4 fragColor;

#include "common.glsl"

float baseHeight(vec2 xz) {
  vec2 uv = xz / uWorldSize + 0.5;
  return textureLod(uHeight, uv, 0.0).r;
}

float baseHeightLod(vec2 xz, float lod) {
  vec2 uv = xz / uWorldSize + 0.5;
  return textureLod(uHeight, uv, lod).r;
}

float maxHeight(vec2 xz, float lod) {
  vec2 uv = xz / uWorldSize + 0.5;
  return textureLod(uHeightMax, uv, lod).r;
}

float heightLod(float dist) {
  float footprint = max(dist * uPixelAngle, 0.5);
  float texel = uWorldSize / uHeightSize;
  return clamp(log2(max(footprint / texel, 1.0)), 0.0, 10.0);
}

float detailHeight(vec2 xz, float dist) {
  float fade = 1.0 - smoothstep(80.0, 300.0, dist);
  if (fade <= 0.001) return 0.0;
  float n = valueNoise2(xz * 0.12) * 2.0 - 1.0;
  n += (valueNoise2(xz * 0.35 + vec2(13.1, -7.7)) * 2.0 - 1.0) * 0.35;
  return n * 1.2 * fade;
}

float quantizeH(float h) {
  return floor(h / uVoxelSize + 0.5) * uVoxelSize;
}

float surfaceHeight(vec2 xz, float dist) {
  float lod = heightLod(dist);
  float h = baseHeightLod(xz, lod) + detailHeight(xz, dist);
  return quantizeH(h);
}

float forestMask(vec2 xz) {
  float n = fbm2(xz * 0.00078 + vec2(13.1, -7.7), 4);
  return smoothstep(0.42, 0.74, n);
}

vec3 terrainAlbedo(vec3 p, vec3 n, float slope, float dist) {
  float h = p.y;
  float moisture = fbm2(p.xz * 0.00145 + vec2(4.0, 9.0), 4);
  float forest = forestMask(p.xz);

  vec3 grass = mix(vec3(0.135, 0.235, 0.070), vec3(0.285, 0.405, 0.115), moisture);
  vec3 dirt = vec3(0.235, 0.155, 0.085);
  vec3 rock = vec3(0.255, 0.235, 0.215);
  vec3 sand = vec3(0.56, 0.49, 0.33);
  vec3 snow = vec3(0.86, 0.89, 0.93);

  vec3 col = grass;
  col = mix(sand, col, smoothstep(uSeaLevel + 0.4, uSeaLevel + 4.5, h));
  col = mix(col, dirt, smoothstep(0.32, 0.64, slope) * 0.55);
  col = mix(col, rock, smoothstep(0.58, 0.92, slope));
  col = mix(col, rock, smoothstep(135.0, 215.0, h) * 0.68);
  col = mix(col, snow, smoothstep(185.0, 270.0, h) * (1.0 - smoothstep(0.32, 0.78, slope)));

  // Distant forest reads as a dark canopy even where no geometry is drawn.
  col = mix(col, vec3(0.045, 0.105, 0.038), forest * smoothstep(380.0, 1900.0, dist) * 0.68);

  // Voxel-scale colour variation and subtle strata.
  vec2 cell = floor(p.xz / uVoxelSize);
  col *= 0.88 + 0.24 * hash12(cell);
  col *= 0.94 + 0.12 * valueNoise2(p.xz * 0.55);

  return col;
}

float terrainShadow(vec3 p, vec3 sunDir) {
  if (sunDir.y < 0.02) return 0.0;
  float t = 0.6;
  for (int i = 0; i < 12; i++) {
    vec3 q = p + sunDir * t;
    float h = surfaceHeight(q.xz, t);
    if (q.y < h + 0.08) return 0.0;
    t += max(1.0, t * 0.72);
  }
  return 1.0;
}

float terrainAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float r = 2.4;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 1.5707963;
    vec2 dir = vec2(cos(a), sin(a));
    float h = surfaceHeight(p.xz + dir * r, 1.0);
    occ += clamp((h - p.y) / r, 0.0, 1.0);
  }
  return 1.0 - occ * 0.175;
}

vec3 shadeWater(vec3 p, vec3 rd, float dist) {
  vec2 q = p.xz;
  float t = uTime * 0.55;

  float e = 0.65;
  float n0 = valueNoise2(q * 0.075 + vec2(t * 0.11, -t * 0.07));
  float nx = valueNoise2((q + vec2(e, 0.0)) * 0.075 + vec2(t * 0.11, -t * 0.07)) - n0;
  float nz = valueNoise2((q + vec2(0.0, e)) * 0.075 + vec2(t * 0.11, -t * 0.07)) - n0;
  float n2 = valueNoise2(q * 0.31 - vec2(t * 0.08, t * 0.05));
  float n2x = valueNoise2((q + vec2(e * 0.35, 0.0)) * 0.31 - vec2(t * 0.08, t * 0.05)) - n2;
  float n2z = valueNoise2((q + vec2(0.0, e * 0.35)) * 0.31 - vec2(t * 0.08, t * 0.05)) - n2;
  vec3 n = normalize(vec3(-(nx * 2.2 + n2x * 0.7), 1.0, -(nz * 2.2 + n2z * 0.7)));

  vec3 refl = reflect(rd, n);
  vec3 skyRef = skyColor(normalize(vec3(refl.x, max(refl.y, 0.03), refl.z)), uSunDir, uSunColor, uSunIntensity, uTime, uCloudCover, uCamPos);

  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  float depth = max(0.0, uSeaLevel - surfaceHeight(q, dist));
  vec3 deep = vec3(0.008, 0.045, 0.062);
  vec3 shallow = vec3(0.055, 0.235, 0.235);
  vec3 water = mix(shallow, deep, clamp(depth / 22.0, 0.0, 1.0));

  vec3 col = mix(water, skyRef, fres);
  float spec = pow(max(dot(reflect(-uSunDir, n), -rd), 0.0), 220.0);
  col += uSunColor * uSunIntensity * spec * 9.0;

  float foam = (1.0 - smoothstep(0.0, 0.75, depth)) * (0.45 + 0.55 * valueNoise2(q * 0.7 + vec2(t * 0.3, -t * 0.2)));
  col = mix(col, vec3(0.82, 0.87, 0.87), foam * 0.55);

  col = applyFog(col, dist, rd, uSunDir, uSunColor, uSunIntensity, uFogDensity, uTime, uCloudCover, uCamPos);
  return col;
}

vec2 rayBox(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (bmin - ro) * inv;
  vec3 t1 = (bmax - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tn = max(max(tmin.x, tmin.y), tmin.z);
  float tf = min(min(tmax.x, tmax.y), tmax.z);
  return vec2(tn, tf);
}

void main() {
  vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  vec4 nearP = uInvViewProj * vec4(ndc, -1.0, 1.0);
  vec4 farP = uInvViewProj * vec4(ndc, 1.0, 1.0);
  vec3 rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  vec3 ro = uCamPos;

  vec3 bmin = vec3(-uWorldSize * 0.5, uMinTerrainHeight - 20.0, -uWorldSize * 0.5);
  vec3 bmax = vec3(uWorldSize * 0.5, uMaxTerrainHeight + 40.0, uWorldSize * 0.5);
  vec2 box = rayBox(ro, rd, bmin, bmax);
  float tMax = min(box.y, uMaxDist);
  if (box.x > box.y || tMax <= 0.0) discard;

  float t = max(box.x, 0.0);
  float tPrev = t;
  float tHit = -1.0;
  float texelWorld = uWorldSize / uHeightSize;

  for (int i = 0; i < 220; i++) {
    if (t > tMax) break;
    vec3 p = ro + rd * t;

    float footprint = max(t * uPixelAngle, 0.5);
    float lod = clamp(log2(max(footprint / texelWorld, 1.0)), 0.0, 11.0);
    float maxH = maxHeight(p.xz, lod) + 2.0;

    if (p.y > maxH) {
      float tToMax = (p.y - maxH) / max(-rd.y, 0.0001);
      float step = max(0.5, min(t * 0.05, tToMax));
      t += step;
    } else {
      float h = surfaceHeight(p.xz, t);
      if (p.y <= h) {
        float a = tPrev;
        float b = t;
        for (int j = 0; j < 6; j++) {
          float m = (a + b) * 0.5;
          vec3 q = ro + rd * m;
          if (q.y <= surfaceHeight(q.xz, m)) b = m;
          else a = m;
        }
        tHit = b;
        break;
      }
      t += max(0.5, t * 0.05);
    }
    tPrev = t;
  }

  float tWater = -1.0;
  if (abs(rd.y) > 0.0001) {
    float tw = (uSeaLevel - ro.y) / rd.y;
    if (tw > 0.0 && tw < tMax && (tHit < 0.0 || tw < tHit)) {
      vec3 wp = ro + rd * tw;
      if (abs(wp.x) < uWorldSize * 0.5 && abs(wp.z) < uWorldSize * 0.5) {
        tWater = tw;
      }
    }
  }

  if (tHit > 0.0 && (tWater < 0.0 || tHit < tWater)) {
    vec3 p = ro + rd * tHit;
    float e = max(0.5, tHit * uPixelAngle * 0.75);
    float hL = quantizeH(surfaceHeight(p.xz - vec2(e, 0.0), tHit));
    float hR = quantizeH(surfaceHeight(p.xz + vec2(e, 0.0), tHit));
    float hD = quantizeH(surfaceHeight(p.xz - vec2(0.0, e), tHit));
    float hU = quantizeH(surfaceHeight(p.xz + vec2(0.0, e), tHit));
    vec3 n = normalize(vec3(hL - hR, 2.0 * e, hD - hU));
    float slope = length(vec2((hR - hL) / (2.0 * e), (hU - hD) / (2.0 * e)));

    vec3 albedo = terrainAlbedo(p, n, slope, tHit);
    float shadow = uShadows == 1 ? terrainShadow(p + n * 0.5, uSunDir) : 1.0;
    float ao = terrainAO(p, n);
    float ndl = max(dot(n, uSunDir), 0.0);
    float cloud = cloudShadow(p.xz, uTime * uCloudSpeed, uCloudCover);

    vec3 sun = uSunColor * uSunIntensity * ndl * shadow * cloud;
    vec3 amb = uSkyAmbient * (0.34 + 0.66 * n.y) * ao;
    vec3 col = albedo * (sun + amb);

    float spec = pow(max(dot(reflect(-uSunDir, n), -rd), 0.0), 48.0) * 0.12 * shadow;
    col += uSunColor * uSunIntensity * spec;

    col = applyFog(col, tHit, rd, uSunDir, uSunColor, uSunIntensity, uFogDensity, uTime, uCloudCover, uCamPos);
    fragColor = vec4(col, 1.0);
    gl_FragDepth = logDepth(tHit);
  } else if (tWater > 0.0) {
    vec3 p = ro + rd * tWater;
    vec3 col = shadeWater(p, rd, tWater);
    fragColor = vec4(col, 1.0);
    gl_FragDepth = logDepth(tWater);
  } else {
    discard;
  }
}
