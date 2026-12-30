import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDirection;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldDirection = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDirection;
  uniform vec3 uMoonDirection;
  uniform float uTime;
  uniform float uCloudCoverage;
  uniform float uCloudDensity;
  uniform float uNightFactor;

  varying vec3 vWorldDirection;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 6; i++) {
      v += a * noise(p);
      p = rot * p * 2.03 + vec2(13.7, 7.1);
      a *= 0.5;
    }
    return v;
  }

  vec3 computeSkyColor(vec3 dir, vec3 sunDir) {
    float sunHeight = clamp(sunDir.y, -1.0, 1.0);
    float dayAmount = smoothstep(-0.18, 0.25, sunHeight);
    float goldenAmount = smoothstep(-0.14, 0.05, sunHeight) * (1.0 - smoothstep(0.08, 0.36, sunHeight));

    float horizon = pow(1.0 - max(dir.y, 0.0), 3.6);
    float upperHorizon = pow(1.0 - max(dir.y, 0.0), 1.6);

    vec3 dayZenith = vec3(0.08, 0.27, 0.62);
    vec3 dayHorizon = vec3(0.58, 0.74, 0.90);

    vec3 goldenZenith = vec3(0.11, 0.20, 0.44);
    vec3 goldenHorizon = vec3(0.96, 0.50, 0.22);

    vec3 nightZenith = vec3(0.008, 0.014, 0.032);
    vec3 nightHorizon = vec3(0.025, 0.045, 0.085);

    vec3 zenith = mix(nightZenith, dayZenith, dayAmount);
    zenith = mix(zenith, goldenZenith, goldenAmount * 0.75);

    vec3 horiz = mix(nightHorizon, dayHorizon, dayAmount);
    horiz = mix(horiz, goldenHorizon, goldenAmount * 0.92);

    vec3 color = mix(zenith, horiz, mix(upperHorizon, horizon, 0.65));

    // Mie forward scattering halo around sun
    float sunDot = max(dot(dir, sunDir), 0.0);
    float mieHalo = pow(sunDot, 8.0) * 0.38 + pow(sunDot, 64.0) * 0.85;
    vec3 sunTint = mix(vec3(1.0, 0.45, 0.16), vec3(1.0, 0.95, 0.84), smoothstep(-0.02, 0.28, sunHeight));
    color += sunTint * mieHalo * smoothstep(-0.22, 0.04, sunHeight);

    // Crisp sun disc
    float sunDisc = smoothstep(0.99925, 0.99968, sunDot);
    color += sunTint * sunDisc * 12.0 * smoothstep(-0.06, 0.02, sunHeight);

    // Moon disc & soft glow at night
    float moonDot = max(dot(dir, normalize(uMoonDirection)), 0.0);
    float moonDisc = smoothstep(0.9991, 0.9995, moonDot);
    float moonGlow = pow(moonDot, 48.0) * 0.18;
    color += vec3(0.75, 0.84, 1.0) * (moonDisc * 2.4 + moonGlow) * uNightFactor;

    // Below-horizon bounce for smooth reflections
    if (dir.y < 0.0) {
      vec3 oceanBounce = mix(vec3(0.01, 0.02, 0.04), vec3(0.06, 0.16, 0.24), dayAmount);
      color = mix(horiz, oceanBounce, clamp(-dir.y * 4.0, 0.0, 1.0));
    }

    return color;
  }

  void main() {
    vec3 dir = normalize(vWorldDirection);
    vec3 sunDir = normalize(uSunDirection);
    vec3 skyColor = computeSkyColor(dir, sunDir);

    // Procedural starfield on upper hemisphere at night
    if (dir.y > 0.0 && uNightFactor > 0.01) {
      vec2 starUv = dir.xz / (dir.y + 0.18) * 180.0;
      vec2 cell = floor(starUv);
      vec2 f = fract(starUv) - 0.5;
      float r = hash(cell);
      if (r > 0.992) {
        float dist = length(f);
        float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + r * 60.0);
        float star = smoothstep(0.28, 0.0, dist) * twinkle;
        skyColor += vec3(0.82, 0.88, 1.0) * star * uNightFactor * smoothstep(0.02, 0.3, dir.y) * 1.3;
      }
    }

    // Layered drifting volumetric-inspired clouds
    if (dir.y > 0.015) {
      float cloudPlane = 1.0 / (dir.y + 0.14);
      vec2 uv = dir.xz * cloudPlane * 0.52 + vec2(uTime * 0.0085, uTime * 0.0032);
      float baseNoise = fbm(uv);
      float detailNoise = fbm(uv * 2.4 - vec2(uTime * 0.006, -uTime * 0.004));
      float shape = baseNoise * 0.78 + detailNoise * 0.22;

      float density = smoothstep(uCloudCoverage, uCloudCoverage + 0.34, shape) * uCloudDensity;
      float horizonFade = smoothstep(0.015, 0.20, dir.y);
      density *= horizonFade;

      if (density > 0.001) {
        // Light-sample offset toward sun for self-shadowing and silver lining
        vec2 lightStep = sunDir.xz * 0.055;
        float shadowSample = fbm(uv + lightStep);
        float lit = clamp(1.0 - smoothstep(uCloudCoverage - 0.05, uCloudCoverage + 0.42, shadowSample) * 0.72, 0.18, 1.0);

        float sunHeight = clamp(sunDir.y, -1.0, 1.0);
        float dayAmount = smoothstep(-0.16, 0.22, sunHeight);
        float goldenAmount = smoothstep(-0.12, 0.06, sunHeight) * (1.0 - smoothstep(0.08, 0.35, sunHeight));

        vec3 cloudLit = mix(vec3(0.09, 0.12, 0.18), vec3(1.0, 0.97, 0.92), dayAmount);
        cloudLit = mix(cloudLit, vec3(1.0, 0.62, 0.34), goldenAmount * 0.85);

        vec3 cloudDark = mix(vec3(0.02, 0.03, 0.06), vec3(0.36, 0.44, 0.56), dayAmount);
        cloudDark = mix(cloudDark, vec3(0.34, 0.24, 0.30), goldenAmount * 0.7);

        float silverLining = pow(max(dot(dir, sunDir), 0.0), 6.0) * (1.0 - density) * 0.65 * dayAmount;
        vec3 finalCloud = mix(cloudDark, cloudLit, lit) + cloudLit * silverLining;

        skyColor = mix(skyColor, finalCloud, clamp(density * 0.92, 0.0, 0.94));
      }
    }

    gl_FragColor = vec4(skyColor, 1.0);
  }
`;

export interface SkySystem {
  mesh: THREE.Mesh;
  uniforms: {
    uSunDirection: { value: THREE.Vector3 };
    uMoonDirection: { value: THREE.Vector3 };
    uTime: { value: number };
    uCloudCoverage: { value: number };
    uCloudDensity: { value: number };
    uNightFactor: { value: number };
  };
  update: (elapsed: number, cameraPos: THREE.Vector3) => void;
  bakeEnvironment: (renderer: THREE.WebGLRenderer, scene: THREE.Scene) => void;
}

export function createSkySystem(scene: THREE.Scene): SkySystem {
  const uniforms = {
    uSunDirection: { value: new THREE.Vector3(0.45, 0.38, -0.8).normalize() },
    uMoonDirection: { value: new THREE.Vector3(-0.45, -0.38, 0.8).normalize() },
    uTime: { value: 0 },
    uCloudCoverage: { value: 0.48 },
    uCloudDensity: { value: 0.82 },
    uNightFactor: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const geometry = new THREE.SphereGeometry(WORLD_CONFIG.skyRadius, 48, 32);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'SkyDome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  scene.add(mesh);

  const envScene = new THREE.Scene();
  const envMesh = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), material);
  envScene.add(envMesh);

  let pmremGenerator: THREE.PMREMGenerator | null = null;
  let currentEnvRT: THREE.WebGLRenderTarget | null = null;

  const bakeEnvironment = (renderer: THREE.WebGLRenderer, targetScene: THREE.Scene) => {
    if (!pmremGenerator) {
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      pmremGenerator.compileEquirectangularShader();
    }
    const nextEnvRT = pmremGenerator.fromScene(envScene, 0.035);
    targetScene.environment = nextEnvRT.texture;
    if (currentEnvRT) currentEnvRT.dispose();
    currentEnvRT = nextEnvRT;
  };

  const update = (elapsed: number, cameraPos: THREE.Vector3) => {
    uniforms.uTime.value = elapsed;
    mesh.position.copy(cameraPos);
  };

  return {
    mesh,
    uniforms,
    update,
    bakeEnvironment,
  };
}
