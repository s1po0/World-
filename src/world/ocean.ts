import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;

  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;
  varying float vWaveHeight;

  // Gerstner wave helper: returns position offset and accumulates tangent/binormal
  vec3 gerstnerWave(vec4 wave, vec2 pos, inout vec3 tangent, inout vec3 binormal) {
    float steepness = wave.z;
    float wavelength = wave.w;
    float k = 6.28318530718 / wavelength;
    float c = sqrt(9.8 / k);
    vec2 d = normalize(wave.xy);
    float f = k * (dot(d, pos) - c * uTime);
    float a = steepness / k;

    tangent += vec3(
      -d.x * d.x * (steepness * sin(f)),
      d.x * (steepness * cos(f)),
      -d.x * d.y * (steepness * sin(f))
    );
    binormal += vec3(
      -d.x * d.y * (steepness * sin(f)),
      d.y * (steepness * cos(f)),
      -d.y * d.y * (steepness * sin(f))
    );

    return vec3(
      d.x * (a * cos(f)),
      a * sin(f),
      d.y * (a * cos(f))
    );
  }

  void main() {
    vec4 worldBase = modelMatrix * vec4(position, 1.0);
    vec2 p = worldBase.xz;

    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);

    // Distance fade to prevent shimmering at the far horizon
    float dist = length(cameraPosition.xz - p);
    float fade = 1.0 - smoothstep(450.0, 1650.0, dist);

    vec3 disp = vec3(0.0);
    disp += gerstnerWave(vec4(1.0, 0.35, 0.14 * fade, 46.0), p, tangent, binormal);
    disp += gerstnerWave(vec4(0.32, 0.94, 0.10 * fade, 27.0), p, tangent, binormal);
    disp += gerstnerWave(vec4(-0.65, 0.76, 0.07 * fade, 15.0), p, tangent, binormal);
    disp += gerstnerWave(vec4(0.82, -0.57, 0.045 * fade, 8.5), p, tangent, binormal);

    worldBase.xyz += disp;
    vWorldPos = worldBase.xyz;
    vWaveNormal = normalize(cross(binormal, tangent));
    vWaveHeight = disp.y;

    gl_Position = projectionMatrix * viewMatrix * worldBase;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uSkyZenithColor;
  uniform vec3 uSkyHorizonColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform sampler2D uHeightMap;
  uniform float uHasHeightMap;
  uniform float uWorldSize;

  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;
  varying float vWaveHeight;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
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
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.07 + vec2(4.2, 9.1);
      a *= 0.5;
    }
    return v;
  }

  // Computes scrolling multi-cascade capillary normal detail
  vec3 computeDetailNormal(vec2 xz, float dist) {
    float fade = 1.0 - smoothstep(100.0, 700.0, dist);
    if (fade < 0.001) return vec3(0.0, 1.0, 0.0);

    vec2 uv1 = xz * 0.14 + vec2(uTime * 0.12, uTime * 0.07);
    vec2 uv2 = xz * 0.34 - vec2(uTime * 0.09, -uTime * 0.15);
    float eps = 0.08;

    float h0 = fbm(uv1) * 0.65 + fbm(uv2) * 0.35;
    float hx = fbm(uv1 + vec2(eps, 0.0)) * 0.65 + fbm(uv2 + vec2(eps, 0.0)) * 0.35;
    float hz = fbm(uv1 + vec2(0.0, eps)) * 0.65 + fbm(uv2 + vec2(0.0, eps)) * 0.35;

    float strength = 0.65 * fade;
    return normalize(vec3((h0 - hx) * strength, 1.0, (h0 - hz) * strength));
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float dist = length(viewVec);
    vec3 viewDir = viewVec / max(dist, 0.0001);
    vec3 sunDir = normalize(uSunDirection);

    vec3 detailN = computeDetailNormal(vWorldPos.xz, dist);
    vec3 N = normalize(vec3(vWaveNormal.x + detailN.x * 0.6, vWaveNormal.y, vWaveNormal.z + detailN.z * 0.6));

    // Optional terrain depth lookup for realistic Beer-Lambert absorption & shore foam
    float waterDepth = 18.0;
    if (uHasHeightMap > 0.5) {
      vec2 hmUv = vWorldPos.xz / uWorldSize + 0.5;
      if (hmUv.x >= 0.0 && hmUv.x <= 1.0 && hmUv.y >= 0.0 && hmUv.y <= 1.0) {
        float terrainH = texture2D(uHeightMap, hmUv).r;
        waterDepth = max(0.0, vWorldPos.y - terrainH);
      }
    }

    // Schlick Fresnel reflection factor
    float ndotv = clamp(dot(N, viewDir), 0.0, 1.0);
    float fresnel = 0.025 + 0.975 * pow(1.0 - ndotv, 4.2);

    // Analytic sky reflection color matching our sky dome
    vec3 R = reflect(-viewDir, N);
    float rHoriz = pow(1.0 - max(R.y, 0.0), 3.0);
    vec3 skyReflect = mix(uSkyZenithColor, uSkyHorizonColor, rHoriz);

    // Beer-Lambert depth absorption: bright turquoise shallows to deep ocean blue
    vec3 shallowColor = vec3(0.04, 0.34, 0.36);
    vec3 deepColor = vec3(0.008, 0.045, 0.11);
    float dayScale = clamp(sunDir.y * 2.5 + 0.35, 0.14, 1.0);
    float absorption = 1.0 - exp(-waterDepth * 0.18);
    vec3 waterColor = mix(shallowColor, deepColor, absorption) * dayScale;

    // Subsurface scattering glow on backlit wave crests
    float sss = pow(clamp(dot(viewDir, -sunDir + N * 0.45), 0.0, 1.0), 4.0);
    sss *= smoothstep(-0.15, 0.85, vWaveHeight) * smoothstep(-0.05, 0.3, sunDir.y);
    waterColor += vec3(0.05, 0.42, 0.40) * sss * 0.7;

    // Combine refracted body color and sky reflection
    vec3 color = mix(waterColor, skyReflect, clamp(fresnel * 0.92, 0.04, 0.96));

    // Crisp solar specular glint
    vec3 halfVec = normalize(sunDir + viewDir);
    float specTight = pow(max(dot(N, halfVec), 0.0), 420.0);
    float specBroad = pow(max(dot(N, halfVec), 0.0), 42.0);
    float sunVis = smoothstep(-0.05, 0.08, sunDir.y);
    color += uSunColor * (specTight * 6.5 + specBroad * 0.35) * sunVis;

    // Foam: breaking crests + shoreline surf when heightmap is connected
    float foamNoise = fbm(vWorldPos.xz * 0.28 + vec2(uTime * 0.18, -uTime * 0.11));
    float crestFoam = smoothstep(0.55, 1.15, vWaveHeight + foamNoise * 0.45) * 0.45;
    float shoreFoam = 0.0;
    if (uHasHeightMap > 0.5) {
      float wavePulse = sin(uTime * 1.9 - waterDepth * 3.5) * 0.5 + 0.5;
      float edgeMask = 1.0 - smoothstep(0.05, 2.6, waterDepth);
      shoreFoam = edgeMask * smoothstep(0.32, 0.72, foamNoise + wavePulse * 0.28) * 0.92;
    }
    float foam = clamp(crestFoam + shoreFoam, 0.0, 1.0);
    vec3 foamColor = mix(vec3(0.28, 0.34, 0.40), vec3(0.95, 0.97, 0.99), dayScale);
    color = mix(color, foamColor, foam * (1.0 - smoothstep(180.0, 680.0, dist)));

    // Soft exponential distance fog matching horizon
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    // Gentle shore alpha blend to hide hard polygon intersection
    float alpha = uHasHeightMap > 0.5 ? smoothstep(0.0, 0.32, waterDepth) : 1.0;
    gl_FragColor = vec4(color, alpha);
  }
`;

export interface OceanSystem {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDirection: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSkyZenithColor: { value: THREE.Color };
    uSkyHorizonColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uHeightMap: { value: THREE.DataTexture | null };
    uHasHeightMap: { value: number };
    uWorldSize: { value: number };
  };
  setHeightMap: (texture: THREE.DataTexture, worldSize: number) => void;
  update: (elapsed: number) => void;
}

export function createOceanSystem(scene: THREE.Scene): OceanSystem {
  const uniforms = {
    uTime: { value: 0 },
    uSunDirection: { value: new THREE.Vector3(0.45, 0.38, -0.8).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uSkyZenithColor: { value: new THREE.Color(0x16459e) },
    uSkyHorizonColor: { value: new THREE.Color(0x94bde6) },
    uFogColor: { value: new THREE.Color(0x94bde6) },
    uFogDensity: { value: 0.00072 },
    uHeightMap: { value: null as THREE.DataTexture | null },
    uHasHeightMap: { value: 0 },
    uWorldSize: { value: WORLD_CONFIG.worldSize as number },
  };

  const geometry = new THREE.PlaneGeometry(3800, 3800, 192, 192);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'OceanSurface';
  mesh.position.y = WORLD_CONFIG.waterLevel;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const setHeightMap = (texture: THREE.DataTexture, worldSize: number) => {
    uniforms.uHeightMap.value = texture;
    uniforms.uHasHeightMap.value = 1;
    uniforms.uWorldSize.value = worldSize;
  };

  return {
    mesh,
    uniforms,
    setHeightMap,
    update: (elapsed: number) => {
      uniforms.uTime.value = elapsed;
    },
  };
}
