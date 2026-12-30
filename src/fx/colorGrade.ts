/**
 * Final film look, applied to the tone-mapped image: filmic contrast, cool shadows
 * against warm highlights, a soft vignette and fine grain.
 */
const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec3 color = texture2D(tDiffuse, vUv).rgb;

    // Gentle S-curve
    color = mix(color, color * color * (3.0 - 2.0 * color), 0.32);

    // Split tone: teal in the shadows, amber in the highlights
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color += vec3(-0.018, 0.008, 0.028) * (1.0 - smoothstep(0.0, 0.55, luma));
    color += vec3(0.032, 0.012, -0.026) * smoothstep(0.4, 1.0, luma);

    luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(luma), color, 1.08);

    vec2 fromCentre = vUv - 0.5;
    color *= 1.0 - smoothstep(0.18, 0.62, dot(fromCentre, fromCentre)) * 0.42;

    float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 437.0, vec2(12.9898, 78.233))) * 43758.5453);
    color += (grain - 0.5) * 0.022;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

export const COLOR_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
  },
  vertexShader: VERTEX,
  fragmentShader: FRAGMENT,
};
