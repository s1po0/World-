/**
 * Water droplets and mud clods thrown up by feet, hooves and bullets.
 * A fixed pool of points simulated on the CPU.
 */
import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { puddleAmount, queryRoad } from '../world/roadPath';
import type { TerrainSystem } from '../world/terrain';

const CAPACITY = 900;

type Surface = 'water' | 'mud';

export interface SplashSystem {
  /** Throws spray if (x, z) is wet or muddy; dry ground does nothing */
  splash: (x: number, z: number, strength: number, dirX?: number, dirZ?: number) => void;
  update: (dt: number, viewportHeight: number, daylight: number) => void;
}

export function createSplashSystem(scene: THREE.Scene, terrain: TerrainSystem): SplashSystem {
  const positions = new Float32Array(CAPACITY * 3);
  const colors = new Float32Array(CAPACITY * 3);
  const sizes = new Float32Array(CAPACITY);
  const alphas = new Float32Array(CAPACITY);
  const velocity = new Float32Array(CAPACITY * 3);
  const life = new Float32Array(CAPACITY);
  const maxLife = new Float32Array(CAPACITY);
  const floor = new Float32Array(CAPACITY);
  let cursor = 0;

  const geometry = new THREE.BufferGeometry();
  const attribute = (array: Float32Array, itemSize: number) => {
    const a = new THREE.BufferAttribute(array, itemSize);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  geometry.setAttribute('position', attribute(positions, 3));
  geometry.setAttribute('aColor', attribute(colors, 3));
  geometry.setAttribute('aSize', attribute(sizes, 1));
  geometry.setAttribute('aAlpha', attribute(alphas, 1));

  const uniforms = { uHalfHeight: { value: 400 }, uDaylight: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      uniform float uHalfHeight;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vColor = aColor;
        vAlpha = aAlpha;
        gl_PointSize = min(aSize * uHalfHeight * projectionMatrix[1][1] / max(-mv.z, 0.1), 48.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDaylight;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.35, d) * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * uDaylight, a);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  const surfaceAt = (x: number, z: number): { kind: Surface; y: number } | null => {
    const ground = terrain.getSurfaceHeight(x, z);
    if (ground < WORLD_CONFIG.waterLevel) return { kind: 'water', y: WORLD_CONFIG.waterLevel };
    const road = queryRoad(x, z);
    if (!road || road.u < 0.08 || road.u > 0.92) return null;
    const wet = puddleAmount(x, z, road.u) > 0.5;
    return { kind: wet ? 'water' : 'mud', y: ground + 0.14 };
  };

  const splash = (x: number, z: number, strength: number, dirX = 0, dirZ = 0) => {
    const surface = surfaceAt(x, z);
    if (!surface) return;
    const water = surface.kind === 'water';
    const count = Math.round((water ? 34 : 12) * strength);
    for (let n = 0; n < count; n++) {
      const i = cursor;
      cursor = (cursor + 1) % CAPACITY;
      const angle = Math.random() * Math.PI * 2;
      const out = (0.3 + Math.random() * 1.5) * strength;
      positions.set(
        [x + Math.cos(angle) * 0.18, surface.y, z + Math.sin(angle) * 0.18],
        i * 3,
      );
      velocity.set(
        [
          Math.cos(angle) * out + dirX * 1.4,
          (water ? 1.6 + Math.random() * 2.4 : 0.8 + Math.random() * 1.6) * Math.sqrt(strength),
          Math.sin(angle) * out + dirZ * 1.4,
        ],
        i * 3,
      );
      const shade = 0.8 + Math.random() * 0.4;
      const base = water ? [0.55, 0.6, 0.62] : [0.12, 0.075, 0.042];
      colors.set([base[0] * shade, base[1] * shade, base[2] * shade], i * 3);
      sizes[i] = water ? 0.025 + Math.random() * 0.05 : 0.04 + Math.random() * 0.06;
      maxLife[i] = 0.45 + Math.random() * 0.45;
      life[i] = maxLife[i];
      floor[i] = surface.y - 0.05;
    }
  };

  const update = (dt: number, viewportHeight: number, daylight: number) => {
    uniforms.uHalfHeight.value = viewportHeight / 2;
    uniforms.uDaylight.value = daylight;
    for (let i = 0; i < CAPACITY; i++) {
      if (life[i] <= 0) {
        alphas[i] = 0;
        continue;
      }
      life[i] -= dt;
      velocity[i * 3 + 1] -= 9.8 * dt;
      positions[i * 3] += velocity[i * 3] * dt;
      positions[i * 3 + 1] += velocity[i * 3 + 1] * dt;
      positions[i * 3 + 2] += velocity[i * 3 + 2] * dt;
      if (positions[i * 3 + 1] < floor[i]) life[i] = 0;
      alphas[i] = Math.max(0, Math.min(1, (life[i] / maxLife[i]) * 1.6)) * 0.85;
    }
    for (const name of ['position', 'aColor', 'aSize', 'aAlpha']) {
      (geometry.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
    }
  };

  return { splash, update };
}
