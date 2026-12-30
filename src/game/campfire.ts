import * as THREE from 'three';
import type { TerrainSystem } from '../world/terrain';

export interface CampfireSystem {
  placeCampfire: (pos: THREE.Vector3, forward: THREE.Vector3) => boolean;
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3, onHeal: (amt: number) => void) => void;
}

interface Campfire {
  light: THREE.PointLight;
  flame: THREE.Mesh;
  position: THREE.Vector3;
  group: THREE.Group;
}

export function createCampfireSystem(scene: THREE.Scene, terrain: TerrainSystem): CampfireSystem {
  const fires: Campfire[] = [];
  const logMat = new THREE.MeshStandardMaterial({ color: 0x3f2a1d, roughness: 0.96 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x57544f, roughness: 0.92 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9f38 });

  const placeCampfire = (playerPos: THREE.Vector3, forward: THREE.Vector3): boolean => {
    const x = playerPos.x + forward.x * 3.2;
    const z = playerPos.z + forward.z * 3.2;
    const y = terrain.getHeight(x, z);
    if (y < 0.8) return false;

    // Limit to 3 active campfires to stay lean
    if (fires.length >= 3) {
      const oldest = fires.shift()!;
      scene.remove(oldest.group);
    }

    const group = new THREE.Group();
    group.position.set(x, y, z);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.95, 6), logMat);
      log.position.set(Math.cos(a) * 0.25, 0.12, Math.sin(a) * 0.25);
      log.rotation.set(Math.PI * 0.42, a, 0);
      group.add(log);

      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), stoneMat);
      st.position.set(Math.cos(a) * 0.72, 0.08, Math.sin(a) * 0.72);
      group.add(st);
    }

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 7), flameMat);
    flame.position.y = 0.48;
    group.add(flame);

    const light = new THREE.PointLight(0xff8a30, 12, 22, 1.5);
    light.position.y = 0.95;
    group.add(light);

    scene.add(group);
    fires.push({
      light,
      flame,
      position: new THREE.Vector3(x, y, z),
      group,
    });
    return true;
  };

  const update = (dt: number, elapsed: number, playerPos: THREE.Vector3, onHeal: (amt: number) => void) => {
    for (const f of fires) {
      f.light.intensity = 10 + Math.sin(elapsed * 12.1) * 2.5 + Math.cos(elapsed * 17.3) * 1.4;
      f.flame.scale.y = 0.85 + Math.sin(elapsed * 13.7) * 0.22;
      if (playerPos.distanceTo(f.position) < 6.5) {
        onHeal(6.5 * dt);
      }
    }
  };

  return {
    placeCampfire,
    update,
  };
}
