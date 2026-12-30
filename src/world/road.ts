import * as THREE from 'three';
import { fbm2D } from '../core/noise';
import type { ReflectionUniforms } from '../fx/puddleReflection';
import { createMudTextures, MUD_TILE_LENGTH } from './mudTextures';
import { puddleAmount, ROAD_POINTS, ROAD_WIDTH, rutShape } from './roadPath';
import type { TerrainSystem } from './terrain';

const ACROSS = 16;

export interface RoadSystem {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  reflectionUniforms: ReflectionUniforms;
}

/** A ribbon draped over the rendered terrain surface, textured with procedural mud */
export function createRoadSystem(scene: THREE.Scene, terrain: TerrainSystem): RoadSystem {
  const rows = ROAD_POINTS.length;
  const cols = ACROSS + 1;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const puddles = new Float32Array(rows * cols);
  const indices: number[] = [];

  for (let i = 0; i < rows; i++) {
    const p = ROAD_POINTS[i];
    for (let j = 0; j < cols; j++) {
      const u = j / ACROSS;
      const off = (u - 0.5) * ROAD_WIDTH;
      const x = p.x - p.tz * off;
      const z = p.z + p.tx * off;
      const edge = Math.abs(u - 0.5) * 2;
      const lumps = fbm2D(x * 0.9, z * 0.9, 3, 2, 0.5, 2203);
      const lift = 0.04 + (1 - edge ** 4) * (0.12 - rutShape(u) * 0.06 + lumps * 0.035);
      const k = i * cols + j;
      positions.set([x, terrain.getSurfaceHeight(x, z) + lift, z], k * 3);
      uvs.set([u, p.s / MUD_TILE_LENGTH], k * 2);
      puddles[k] = puddleAmount(x, z, u);
      if (i < rows - 1 && j < ACROSS) {
        indices.push(k, k + 1, k + cols, k + 1, k + cols + 1, k + cols);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aPuddle', new THREE.BufferAttribute(puddles, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const textures = createMudTextures();
  const material = new THREE.MeshStandardMaterial({
    map: textures.map,
    normalMap: textures.normalMap,
    roughnessMap: textures.roughnessMap,
    roughness: 1,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const reflectionUniforms: ReflectionUniforms = {
    uReflection: { value: null },
    uReflectionMatrix: { value: new THREE.Matrix4() },
    uPlaneY: { value: 0 },
    uReflectionOn: { value: 0 },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, reflectionUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPuddle;
        uniform mat4 uReflectionMatrix;
        varying vec4 vReflectionCoord;
        varying float vPuddle;
        varying vec3 vRoadWorld;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPuddle = aPuddle;
        vRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vReflectionCoord = uReflectionMatrix * vec4(vRoadWorld, 1.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vPuddle;
        varying vec3 vRoadWorld;
        varying vec4 vReflectionCoord;
        uniform sampler2D uReflection;
        uniform float uPlaneY;
        uniform float uReflectionOn;
        float roadHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float roadNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
                     mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Ragged verges instead of a ruler-straight ribbon edge
        float edge = abs(vMapUv.x - 0.5) * 2.0;
        float ragged = roadNoise(vRoadWorld.xz * 1.3) * 0.65 + roadNoise(vRoadWorld.xz * 4.1) * 0.35;
        if (edge > 0.68 + ragged * 0.34) discard;
        // Large-scale variation hides the texture repeat
        diffuseColor.rgb *= 0.78 + roadNoise(vRoadWorld.xz * 0.11) * 0.46;
        float puddle = smoothstep(0.25, 0.75, vPuddle + (roadNoise(vRoadWorld.xz * 2.7) - 0.5) * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.42, puddle);
        // Near the summit, snow lies on the verges and crown but the ruts stay churned
        float ruts = exp(-pow((vMapUv.x - 0.29) / 0.09, 2.0)) + exp(-pow((vMapUv.x - 0.71) / 0.09, 2.0));
        float snow = smoothstep(46.0, 57.0, vRoadWorld.y + (roadNoise(vRoadWorld.xz * 0.7) - 0.5) * 9.0);
        snow *= 1.0 - clamp(ruts, 0.0, 1.0) * 0.75;
        puddle *= 1.0 - snow;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.76, 0.82), snow);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.045, puddle);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Standing water is level, apart from a faint breeze ripple
        vec2 ripple = vec2(roadNoise(vRoadWorld.xz * 3.1), roadNoise(vRoadWorld.xz * 3.1 + 19.0)) - 0.5;
        vec3 waterNormal = normalize((viewMatrix * vec4(ripple.x * 0.06, 1.0, ripple.y * 0.06, 0.0)).xyz);
        normal = normalize(mix(normal, waterNormal, puddle));`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (uReflectionOn > 0.5 && vReflectionCoord.w > 0.0) {
          vec4 coord = vReflectionCoord;
          coord.xy += ripple * 0.018 * coord.w;
          vec3 mirrored = texture2DProj(uReflection, coord).rgb;
          float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float fresnel = 0.16 + 0.84 * pow(1.0 - facing, 3.0);
          // Fade where the road has climbed or dropped away from the mirror plane
          float level = 1.0 - smoothstep(0.5, 1.6, abs(vRoadWorld.y - uPlaneY));
          outgoingLight = mix(outgoingLight, mirrored, puddle * level * clamp(fresnel * 1.5, 0.0, 0.95));
        }
        #include <opaque_fragment>`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'MudRoad';
  mesh.receiveShadow = true;
  scene.add(mesh);

  return { mesh, material, reflectionUniforms };
}
