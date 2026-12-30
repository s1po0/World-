/**
 * Soft ambient-occlusion patches where objects meet the ground. The sun's shadow
 * map is too coarse to anchor feet, trunks and boulders on its own.
 */
import * as THREE from 'three';
import { queryRoad, ROAD_WIDTH } from '../world/roadPath';
import type { TerrainSystem } from '../world/terrain';

export interface GroundSpot {
  x: number;
  z: number;
  width: number;
  length: number;
  yaw: number;
  /** Ground speed in m/s, for things that can kick up spray */
  speed?: number;
}

const MAX_DYNAMIC = 64;

export interface ContactShadowSystem {
  update: (spots: GroundSpot[]) => void;
}

function createBlobTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export function createContactShadows(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  staticSpots: GroundSpot[],
): ContactShadowSystem {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: 0x000000,
    map: createBlobTexture(),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();
  const tilt = new THREE.Quaternion();
  const spin = new THREE.Quaternion();
  const dummy = new THREE.Object3D();

  const place = (mesh: THREE.InstancedMesh, index: number, s: GroundSpot) => {
    const e = 0.6;
    const h = terrain.getSurfaceHeight;
    normal.set(h(s.x - e, s.z) - h(s.x + e, s.z), 2 * e, h(s.x, s.z - e) - h(s.x, s.z + e)).normalize();
    const onRoad = (queryRoad(s.x, s.z)?.dist ?? Infinity) < ROAD_WIDTH / 2;
    dummy.position.set(s.x, h(s.x, s.z) + (onRoad ? 0.18 : 0.06), s.z);
    tilt.setFromUnitVectors(up, normal);
    spin.setFromAxisAngle(up, s.yaw);
    dummy.quaternion.copy(tilt).multiply(spin);
    dummy.scale.set(s.width, 1, s.length);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  };

  const fixed = new THREE.InstancedMesh(geometry, material, staticSpots.length);
  staticSpots.forEach((s, i) => place(fixed, i, s));
  fixed.instanceMatrix.needsUpdate = true;

  const moving = new THREE.InstancedMesh(geometry, material, MAX_DYNAMIC);
  moving.count = 0;
  // Instances roam the whole island, so a single bounding sphere would be wrong
  moving.frustumCulled = false;

  scene.add(fixed, moving);

  return {
    update: (spots) => {
      const n = Math.min(spots.length, MAX_DYNAMIC);
      for (let i = 0; i < n; i++) place(moving, i, spots[i]);
      moving.count = n;
      moving.instanceMatrix.needsUpdate = true;
    },
  };
}
