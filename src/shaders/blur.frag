#version 300 es
precision highp float;

uniform sampler2D uTexture;
uniform vec2 uTexel;
uniform vec2 uDirection;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy * uTexel;
  vec2 d = uDirection * uTexel;

  vec3 c = texture(uTexture, uv).rgb * 0.227027;
  c += texture(uTexture, uv + d * 1.384615).rgb * 0.316216;
  c += texture(uTexture, uv - d * 1.384615).rgb * 0.316216;
  c += texture(uTexture, uv + d * 3.230769).rgb * 0.070270;
  c += texture(uTexture, uv - d * 3.230769).rgb * 0.070270;
  fragColor = vec4(c, 1.0);
}
