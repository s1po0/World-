import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { createRng, fbm2D } from '../core/noise';
import type { GroundSpot } from '../fx/contactShadows';
import { queryRoad, ROAD_POINTS } from './roadPath';
import type { TerrainSystem } from './terrain';

export interface FoliageSystem {
  treePositions: THREE.Vector3[];
  /** Footprints of trunks and boulders for contact shading */
  groundSpots: GroundSpot[];
  update: (elapsed: number) => void;
}

/**
 * Generates instanced multi-tiered pine trees, coastal boulders, and wind-swaying
 * grass tufts across the island while automatically clearing beaches, steep cliffs,
 * and the isolated village valley.
 */
export function createFoliageSystem(scene: THREE.Scene, terrain: TerrainSystem): FoliageSystem {
  const rng = createRng(WORLD_CONFIG.seed + 555);
  const maxTrees = 1250;
  const maxRoadside = 220;
  const maxRocks = 420;
  const maxGrass = 3200;

  // --- Shared procedural pine tree geometries ---
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.42, 4.6, 6);
  trunkGeo.translate(0, 2.3, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c20,
    roughness: 0.96,
    metalness: 0.0,
  });

  // Layered conifer foliage cone tiers merged manually via three instanced meshes
  const tier1Geo = new THREE.ConeGeometry(2.75, 4.2, 7);
  tier1Geo.translate(0, 5.2, 0);
  const tier2Geo = new THREE.ConeGeometry(2.15, 3.8, 7);
  tier2Geo.translate(0, 7.6, 0);
  const tier3Geo = new THREE.ConeGeometry(1.45, 3.2, 7);
  tier3Geo.translate(0, 9.8, 0);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
  });

  // Subtle GPU wind sway on tree canopy vertices
  const windUniform = { value: 0 };
  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWindTime;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float hFactor = clamp((position.y - 3.0) / 8.0, 0.0, 1.0);
        vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float phase = instPos.x * 0.09 + instPos.z * 0.07;
        transformed.x += sin(uWindTime * 1.15 + phase) * 0.16 * hFactor;
        transformed.z += cos(uWindTime * 0.92 + phase * 1.3) * 0.11 * hFactor;
        `,
      );
  };

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees + maxRoadside);
  const tier1Mesh = new THREE.InstancedMesh(tier1Geo, foliageMat, maxTrees + maxRoadside);
  const tier2Mesh = new THREE.InstancedMesh(tier2Geo, foliageMat, maxTrees + maxRoadside);
  const tier3Mesh = new THREE.InstancedMesh(tier3Geo, foliageMat, maxTrees + maxRoadside);

  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  tier1Mesh.castShadow = true;
  tier1Mesh.receiveShadow = true;
  tier2Mesh.castShadow = true;
  tier2Mesh.receiveShadow = true;
  tier3Mesh.castShadow = true;

  const dummy = new THREE.Object3D();
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  const treePositions: THREE.Vector3[] = [];
  const groundSpots: GroundSpot[] = [];

  let treeCount = 0;
  let attempts = 0;
  const spread = WORLD_CONFIG.islandRadius * 0.94;

  const plantPine = (x: number, y: number, z: number) => {
    const scale = 0.72 + rng() * 0.78;
    const rotY = rng() * Math.PI * 2;
    dummy.position.set(x, y - 0.25, z);
    dummy.rotation.set((rng() - 0.5) * 0.05, rotY, (rng() - 0.5) * 0.05);
    dummy.scale.set(scale * (0.9 + rng() * 0.22), scale, scale * (0.9 + rng() * 0.22));
    dummy.updateMatrix();

    trunkMesh.setMatrixAt(treeCount, dummy.matrix);
    tier1Mesh.setMatrixAt(treeCount, dummy.matrix);
    tier2Mesh.setMatrixAt(treeCount, dummy.matrix);
    tier3Mesh.setMatrixAt(treeCount, dummy.matrix);

    // Realistic pine foliage color variation (rich dark spruce to sunlit sage)
    const tint = rng();
    color.setHSL(0.28 + tint * 0.06, 0.34 + tint * 0.14, 0.14 + tint * 0.09);
    tier1Mesh.setColorAt(treeCount, color);
    color.multiplyScalar(1.1);
    tier2Mesh.setColorAt(treeCount, color);
    color.multiplyScalar(1.12);
    tier3Mesh.setColorAt(treeCount, color);

    treePositions.push(new THREE.Vector3(x, y, z));
    groundSpots.push({ x, z, width: 4.4 * scale, length: 4.4 * scale, yaw: 0 });
    treeCount++;
  };

  while (treeCount < maxTrees && attempts < maxTrees * 14) {
    attempts++;
    const x = (rng() * 2 - 1) * spread;
    const z = (rng() * 2 - 1) * spread;
    const y = terrain.getHeight(x, z);

    // Suitable forest elevation window
    if (y < 4.4 || y > 49) continue;

    // Keep landing beach & hidden village valley open
    if (Math.hypot(x - terrain.spawnPoint.x, z - terrain.spawnPoint.z) < 28) continue;
    if (Math.hypot(x - terrain.villageCenter.x, z - terrain.villageCenter.z) < 52) continue;

    if ((queryRoad(x, z)?.dist ?? Infinity) < 6) continue;

    // Natural forest clustering using low-frequency noise
    const grove = fbm2D(x * 0.0085, z * 0.0085, 2, 2, 0.5, 313);
    if (grove < -0.18 && rng() > 0.25) continue;

    terrain.getNormal(x, z, normal);
    if (normal.y < 0.80) continue;

    plantPine(x, y, z);
  }

  // A loose avenue along the track so its shade falls across the mud
  let side = 1;
  for (let i = 8; i < ROAD_POINTS.length && treeCount < maxTrees + maxRoadside; i += 9) {
    const p = ROAD_POINTS[i];
    side = -side;
    const off = side * (6.5 + rng() * 6);
    const x = p.x - p.tz * off;
    const z = p.z + p.tx * off;
    const y = terrain.getHeight(x, z);
    if (y < 2.2 || y > 52) continue;
    if (Math.hypot(x - terrain.spawnPoint.x, z - terrain.spawnPoint.z) < 14) continue;
    if ((queryRoad(x, z)?.dist ?? Infinity) < 6) continue;
    plantPine(x, y, z);
  }

  trunkMesh.count = treeCount;
  tier1Mesh.count = treeCount;
  tier2Mesh.count = treeCount;
  tier3Mesh.count = treeCount;
  trunkMesh.instanceMatrix.needsUpdate = true;
  tier1Mesh.instanceMatrix.needsUpdate = true;
  tier2Mesh.instanceMatrix.needsUpdate = true;
  tier3Mesh.instanceMatrix.needsUpdate = true;
  if (tier1Mesh.instanceColor) tier1Mesh.instanceColor.needsUpdate = true;
  if (tier2Mesh.instanceColor) tier2Mesh.instanceColor.needsUpdate = true;
  if (tier3Mesh.instanceColor) tier3Mesh.instanceColor.needsUpdate = true;

  scene.add(trunkMesh, tier1Mesh, tier2Mesh, tier3Mesh);

  // --- Instanced weathered boulders ---
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  // Subtle vertex displacement for organic craggy silhouette
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const n = 0.78 + Math.abs(Math.sin(vx * 3.1 + vy * 2.4 + vz * 1.9)) * 0.36;
    rPos.setXYZ(i, vx * n, vy * n * 0.72, vz * n);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
  });
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, maxRocks);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;

  let rockCount = 0;
  attempts = 0;
  while (rockCount < maxRocks && attempts < maxRocks * 10) {
    attempts++;
    const x = (rng() * 2 - 1) * spread;
    const z = (rng() * 2 - 1) * spread;
    const y = terrain.getHeight(x, z);
    if (y < 0.1 || y > 78) continue;
    if (Math.hypot(x - terrain.spawnPoint.x, z - terrain.spawnPoint.z) < 28) continue;
    if (Math.hypot(x - terrain.villageCenter.x, z - terrain.villageCenter.z) < 38) continue;

    const scale = 0.6 + Math.pow(rng(), 2) * 3.4;
    if ((queryRoad(x, z)?.dist ?? Infinity) < 4.5 + scale) continue;
    dummy.position.set(x, y - scale * 0.25, z);
    dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    dummy.scale.set(scale * (0.8 + rng() * 0.5), scale * (0.7 + rng() * 0.4), scale * (0.8 + rng() * 0.5));
    dummy.updateMatrix();
    rockMesh.setMatrixAt(rockCount, dummy.matrix);

    const shade = 0.28 + rng() * 0.2;
    color.setRGB(shade * 1.03, shade, shade * 0.95);
    rockMesh.setColorAt(rockCount, color);
    groundSpots.push({ x, z, width: scale * 2.9, length: scale * 2.9, yaw: 0 });
    rockCount++;
  }
  rockMesh.count = rockCount;
  rockMesh.instanceMatrix.needsUpdate = true;
  if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
  scene.add(rockMesh);

  // --- Wind-swaying grass tufts ---
  const bladeGeo = new THREE.ConeGeometry(0.11, 0.85, 3);
  bladeGeo.translate(0, 0.42, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWindTime;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float tip = clamp(position.y / 0.85, 0.0, 1.0);
        vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float wave = sin(uWindTime * 2.2 + instPos.x * 0.25 + instPos.z * 0.19);
        transformed.x += wave * 0.24 * tip * tip;
        transformed.z += cos(uWindTime * 1.7 + instPos.z * 0.22) * 0.14 * tip * tip;
        `,
      );
  };

  const grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, maxGrass);
  grassMesh.receiveShadow = true;

  let grassCount = 0;
  attempts = 0;
  while (grassCount < maxGrass && attempts < maxGrass * 10) {
    attempts++;
    const x = (rng() * 2 - 1) * spread * 0.85;
    const z = (rng() * 2 - 1) * spread * 0.85;
    const y = terrain.getHeight(x, z);
    if (y < 3.6 || y > 44) continue;
    if ((queryRoad(x, z)?.dist ?? Infinity) < 4) continue;
    terrain.getNormal(x, z, normal);
    if (normal.y < 0.86) continue;

    const s = 0.65 + rng() * 0.95;
    dummy.position.set(x, y - 0.05, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.7 + rng() * 0.7), s);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(grassCount, dummy.matrix);

    const gTint = rng();
    color.setHSL(0.22 + gTint * 0.08, 0.36 + gTint * 0.16, 0.24 + gTint * 0.12);
    grassMesh.setColorAt(grassCount, color);
    grassCount++;
  }
  grassMesh.count = grassCount;
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  scene.add(grassMesh);

  return {
    treePositions,
    groundSpots,
    update: (elapsed: number) => {
      windUniform.value = elapsed;
    },
  };
}
