in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSource;
uniform vec2 uDir;     /* texel step * direction */

void main() {
  /* 9-tap gaussian, linear sampled. */
  vec3 c = texture(uSource, vUv).rgb * 0.227027;
  c += texture(uSource, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture(uSource, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture(uSource, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture(uSource, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  fragColor = vec4(c, 1.0);
}