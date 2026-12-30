import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { clamp, fbm2D, ridged2D, smoothstep } from '../core/noise';

export type BiomeZone =
  | 'Deep Ocean'
  | 'Coral Shoreline'
  | 'Coastal Forest'
  | 'Whispering Woods'
  | 'Highland Ridge'
  | 'Alpine Peaks'
  | 'Hidden Valley';

export interface IslandLandmark {
  name: string;
  position: THREE.Vector3;
  radius: number;
}

export interface TerrainSystem {
  mesh: THREE.Mesh;
  heightMapTexture: THREE.DataTexture;
  getHeight: (x: number, z: number) => number;
  /** Height of the rendered (triangulated) mesh, for decals that must not sink into it */
  getSurfaceHeight: (x: number, z: number) => number;
  getNormal: (x: number, z: number, target?: THREE.Vector3) => THREE.Vector3;
  getBiome: (x: number, z: number) => BiomeZone;
  spawnPoint: THREE.Vector3;
  villageCenter: THREE.Vector3;
  landmarks: IslandLandmark[];
}

/** Coordinates for the secluded inland village — far from the southern landing beach */
const VILLAGE_X = 85;
const VILLAGE_Z = -210;
const VILLAGE_FLAT_RADIUS = 58;

/** Coordinates for the southern landing beach where the player starts */
const SPAWN_X = -18;
const SPAWN_Z = 345;

/**
 * Computes deterministic world elevation at (x, z) in meters.
 * Designed as a large, believable volcanic/alpine island with:
 * - Wide sandy southern cove for the player landing
 * - Sweeping coastal plains & pine forests
 * - Dramatic ridged mountain backdrop protecting the northern interior
 * - A hidden, gently terraced valley deep inside where the isolated people live
 */
export function sampleTerrainHeight(x: number, z: number): number {
  const s = WORLD_CONFIG.seed;
  const radius = WORLD_CONFIG.islandRadius;

  // Distort island outline so it never looks like a geometric circle
  const warpX = fbm2D(x * 0.0022, z * 0.0022, 3, 2, 0.5, s + 11) * 95;
  const warpZ = fbm2D(x * 0.0022, z * 0.0022, 3, 2, 0.5, s + 29) * 95;
  const dx = x + warpX;
  const dz = z + warpZ;
  const distNorm = Math.sqrt(dx * dx + dz * dz) / radius;

  // Smooth island falloff from center to ocean floor
  const islandMask = 1 - smoothstep(0.28, 1.02, distNorm);
  const coastDrop = smoothstep(0.84, 1.15, distNorm) * 28;

  // Broad rolling landmass
  const broad = (fbm2D(x * 0.0018, z * 0.0018, 5, 2.02, 0.5, s + 43) * 0.5 + 0.5) * 46;

  // Alpine ridges biased toward the northern & western flanks
  const ridge = ridged2D(x * 0.0027, z * 0.0027, 4, 2.1, 0.52, s + 71);
  const northWeight = smoothstep(140, -320, z) * 0.8 + 0.25;
  const mountains = ridge * ridge * 112 * northWeight * smoothstep(0.18, 0.55, islandMask);

  // Subtle rocky micro-variation
  const detail = fbm2D(x * 0.014, z * 0.014, 3, 2.05, 0.45, s + 97) * 3.8 * islandMask;

  // Base height above/below sea level
  let h = (broad + mountains + detail) * islandMask - 10.5 - coastDrop;

  // Carve a calm shallow bay/cove on the south landing side
  const coveDist = Math.hypot(x - SPAWN_X, z - (SPAWN_Z + 125));
  if (coveDist < 190) {
    const coveMask = 1 - smoothstep(40, 190, coveDist);
    h = h * (1 - coveMask * 0.72) + -2.8 * coveMask * 0.72;
  }

  // Gently flatten the hidden inland valley for the isolated human village
  const vDist = Math.hypot(x - VILLAGE_X, z - VILLAGE_Z);
  if (vDist < VILLAGE_FLAT_RADIUS + 65) {
    const flatBlend = 1 - smoothstep(VILLAGE_FLAT_RADIUS * 0.65, VILLAGE_FLAT_RADIUS + 65, vDist);
    const targetValleyHeight = 24.5;
    h = h * (1 - flatBlend) + targetValleyHeight * flatBlend;
  }

  return h;
}

/**
 * Generates a tileable high-frequency procedural normal map on an offscreen canvas
 * so close-up terrain dirt, grass, and rock catch sunlight realistically.
 */
function createMicroNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Seamless periodic sampling via sine/cosine wrap approximation
      const u = (x / size) * 24;
      const v = (y / size) * 24;
      heights[y * size + x] = fbm2D(u, v, 3, 2.0, 0.5, 991) * 0.5 + 0.5;
    }
  }

  const strength = 2.8;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(96, 96);
  return tex;
}

/**
 * Cheap subsurface scattering for snow: sunlight wraps past the shadow line and
 * bleeds through toward the viewer as a cold blue glow.
 */
function addSnowScattering(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSnow;
        varying float vSnow;
        varying vec3 vSnowWorld;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSnow = aSnow;
        vSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vSnow;
        varying vec3 vSnowWorld;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.62, vSnow);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        if (vSnow > 0.001) {
          vec3 toSun = directionalLights[0].direction;
          vec3 sunColor = directionalLights[0].color;
          vec3 toEye = normalize(vViewPosition);
          float ndl = dot(normal, toSun);
          float wrap = clamp((ndl + 0.75) / 1.75, 0.0, 1.0) - clamp(ndl, 0.0, 1.0);
          float through = pow(clamp(dot(toEye, -normalize(toSun + normal * 0.45)), 0.0, 1.0), 3.0);
          vec3 ice = vec3(0.34, 0.6, 1.0);
          reflectedLight.directDiffuse += vSnow * sunColor * ice * (wrap * 0.2 + through * 0.32 + 0.025);

          // Sparse ice crystals that glint as the view moves
          vec3 cell = floor(vSnowWorld * 14.0);
          float seed = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float facing = pow(max(dot(normal, normalize(toSun + toEye)), 0.0), 12.0);
          float nearby = 1.0 - smoothstep(12.0, 45.0, length(vViewPosition));
          reflectedLight.directSpecular += vSnow * sunColor * step(0.993, seed) * facing * nearby * 1.6;
        }
        #endif`,
      );
  };
}

export function createTerrainSystem(scene: THREE.Scene): TerrainSystem {
  const worldSize = WORLD_CONFIG.worldSize;
  const segments = 240;

  const geometry = new THREE.PlaneGeometry(worldSize, worldSize, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const vertexCount = posAttr.count;

  // Populate height values
  for (let i = 0; i < vertexCount; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, sampleTerrainHeight(x, z));
  }
  geometry.computeVertexNormals();

  // Biome-aware vertex coloring (wet sand, dry beach, meadow, pine moss, cliff rock, snow)
  const normAttr = geometry.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(vertexCount * 3);

  const cDeepBed = new THREE.Color(0x283635);
  const cWetSand = new THREE.Color(0x6e624e);
  const cDrySand = new THREE.Color(0xb8a37e);
  const cMeadow = new THREE.Color(0x4a6335);
  const cForestFloor = new THREE.Color(0x324729);
  const cAlpineGrass = new THREE.Color(0x5d6844);
  const cRock = new THREE.Color(0x5c5a55);
  const cDarkCliff = new THREE.Color(0x3d3b37);
  const cSnow = new THREE.Color(0xdbe3ea);
  const cVillageDirt = new THREE.Color(0x73624b);
  const tmpColor = new THREE.Color();
  const snowAmount = new Float32Array(vertexCount);

  for (let i = 0; i < vertexCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i); // 1 = flat, 0 = vertical cliff
    const slope = 1 - ny;

    const macroTint = fbm2D(x * 0.008, z * 0.008, 3, 2, 0.5, 503) * 0.5 + 0.5;

    if (y < -2.5) {
      tmpColor.copy(cDeepBed);
    } else if (y < 1.2) {
      tmpColor.copy(cWetSand).lerp(cDrySand, smoothstep(-1.0, 1.2, y));
    } else if (y < 4.5) {
      tmpColor.copy(cDrySand).lerp(cMeadow, smoothstep(1.8, 4.5, y));
    } else if (y < 42) {
      tmpColor.copy(cForestFloor).lerp(cMeadow, macroTint);
    } else {
      tmpColor.copy(cAlpineGrass).lerp(cRock, smoothstep(46, 68, y));
    }

    // Exposed cliff rock on steep slopes
    const rockBlend = smoothstep(0.16, 0.38, slope);
    if (rockBlend > 0) {
      const cliffShade = tmpColor.clone().copy(cRock).lerp(cDarkCliff, smoothstep(0.32, 0.65, slope));
      tmpColor.lerp(cliffShade, rockBlend);
    }

    // Snow settles on the gentler ground of the summits
    const snow =
      smoothstep(45, 55, y + (macroTint - 0.5) * 12) * (1 - smoothstep(0.2, 0.46, slope));
    tmpColor.lerp(cSnow, snow);
    snowAmount[i] = snow;

    // Subtle dirt path clearing inside the isolated village valley
    const vDist = Math.hypot(x - VILLAGE_X, z - VILLAGE_Z);
    if (vDist < VILLAGE_FLAT_RADIUS * 0.78) {
      const dirtMask = 1 - smoothstep(VILLAGE_FLAT_RADIUS * 0.32, VILLAGE_FLAT_RADIUS * 0.78, vDist);
      tmpColor.lerp(cVillageDirt, dirtMask * 0.68);
    }

    // Subtle brightness variation to break tiling
    const jitter = 0.92 + macroTint * 0.16;
    colors[i * 3] = clamp(tmpColor.r * jitter, 0, 1);
    colors[i * 3 + 1] = clamp(tmpColor.g * jitter, 0, 1);
    colors[i * 3 + 2] = clamp(tmpColor.b * jitter, 0, 1);
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSnow', new THREE.BufferAttribute(snowAmount, 1));

  const normalMap = createMicroNormalTexture();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });

  addSnowScattering(material);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'IslandTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  scene.add(mesh);

  // Build GPU float heightmap DataTexture for ocean depth absorption & shoreline foam
  const hmRes = 256;
  const hmData = new Float32Array(hmRes * hmRes * 4);
  for (let row = 0; row < hmRes; row++) {
    const z = ((row / (hmRes - 1)) - 0.5) * worldSize;
    for (let col = 0; col < hmRes; col++) {
      const x = ((col / (hmRes - 1)) - 0.5) * worldSize;
      const h = sampleTerrainHeight(x, z);
      const idx = (row * hmRes + col) * 4;
      hmData[idx] = h;
      hmData[idx + 1] = 0;
      hmData[idx + 2] = 0;
      hmData[idx + 3] = 1;
    }
  }
  const heightMapTexture = new THREE.DataTexture(hmData, hmRes, hmRes, THREE.RGBAFormat, THREE.FloatType);
  heightMapTexture.magFilter = THREE.LinearFilter;
  heightMapTexture.minFilter = THREE.LinearFilter;
  heightMapTexture.wrapS = THREE.ClampToEdgeWrapping;
  heightMapTexture.wrapT = THREE.ClampToEdgeWrapping;
  heightMapTexture.needsUpdate = true;

  const getHeight = (x: number, z: number) => sampleTerrainHeight(x, z);

  const vertexHeight = (ix: number, iz: number) => posAttr.getY(iz * (segments + 1) + ix);

  const getSurfaceHeight = (x: number, z: number) => {
    const gx = clamp((x / worldSize + 0.5) * segments, 0, segments - 1e-4);
    const gz = clamp((z / worldSize + 0.5) * segments, 0, segments - 1e-4);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    // Same diagonal split as THREE.PlaneGeometry
    const hb = vertexHeight(ix, iz + 1);
    const hd = vertexHeight(ix + 1, iz);
    if (fx + fz <= 1) {
      const ha = vertexHeight(ix, iz);
      return ha + (hd - ha) * fx + (hb - ha) * fz;
    }
    const hc = vertexHeight(ix + 1, iz + 1);
    return hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fz);
  };

  const getNormal = (x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 => {
    const eps = 1.2;
    const hL = sampleTerrainHeight(x - eps, z);
    const hR = sampleTerrainHeight(x + eps, z);
    const hD = sampleTerrainHeight(x, z - eps);
    const hU = sampleTerrainHeight(x, z + eps);
    return target.set(hL - hR, 2 * eps, hD - hU).normalize();
  };

  const getBiome = (x: number, z: number): BiomeZone => {
    const h = sampleTerrainHeight(x, z);
    const vDist = Math.hypot(x - VILLAGE_X, z - VILLAGE_Z);
    if (vDist < VILLAGE_FLAT_RADIUS + 20) return 'Hidden Valley';
    if (h < -0.2) return 'Deep Ocean';
    if (h < 3.5) return 'Coral Shoreline';
    if (h < 22) return 'Coastal Forest';
    if (h < 44) return 'Whispering Woods';
    if (h < 68) return 'Highland Ridge';
    return 'Alpine Peaks';
  };

  const spawnPoint = new THREE.Vector3(SPAWN_X, Math.max(2.2, getHeight(SPAWN_X, SPAWN_Z)), SPAWN_Z);
  const villageCenter = new THREE.Vector3(VILLAGE_X, getHeight(VILLAGE_X, VILLAGE_Z), VILLAGE_Z);

  const landmarks: IslandLandmark[] = [
    { name: 'Southern Cove', position: spawnPoint.clone(), radius: 70 },
    { name: 'Hidden Valley Village', position: villageCenter.clone(), radius: VILLAGE_FLAT_RADIUS + 18 },
  ];

  return {
    mesh,
    heightMapTexture,
    getHeight,
    getSurfaceHeight,
    getNormal,
    getBiome,
    spawnPoint,
    villageCenter,
    landmarks,
  };
}
