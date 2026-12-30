import type { GroundSpot } from '../fx/contactShadows';
import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { clamp, createRng } from '../core/noise';
import type { TerrainSystem } from '../world/terrain';

interface IslanderEntity {
  group: THREE.Group;
  legs: THREE.Mesh[];
  arms: THREE.Mesh[];
  position: THREE.Vector3;
  homePos: THREE.Vector3;
  patrolTarget: THREE.Vector3;
  yaw: number;
  role: 'guard' | 'villager' | 'elder';
  walkPhase: number;
  waitTimer: number;
  alerted: boolean;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  speedY: number;
  driftX: number;
  driftZ: number;
  age: number;
  maxAge: number;
}

export interface VillageSystem {
  discovered: boolean;
  alertLevel: number; // 0..1
  alertGunshot: (origin: THREE.Vector3) => void;
  /** Appends where each islander stands */
  getFootprints: (out: GroundSpot[]) => void;
  update: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerNoise: number,
    isNight: boolean,
    onDiscovered: () => void,
    onAlertHostile: (message: string) => void,
  ) => void;
}

function buildHut(woodMat: THREE.Material, thatchMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();

  // Raised timber base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.7, 8), woodMat);
  base.position.y = 0.35;
  base.receiveShadow = true;
  base.castShadow = true;
  g.add(base);

  // Cylindrical timber walls
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.65, 3.2, 10), woodMat);
  wall.position.y = 2.25;
  wall.castShadow = true;
  wall.receiveShadow = true;
  g.add(wall);

  // Conical thatched roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.85, 3.4, 10), thatchMat);
  roof.position.y = 5.2;
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Doorway frame
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.2, 0.4), darkMat);
  door.position.set(0, 1.75, 3.48);
  g.add(door);

  return g;
}

function buildWatchtower(woodMat: THREE.Material, thatchMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const legGeo = new THREE.CylinderGeometry(0.18, 0.24, 9.2, 6);
  const offsets = [
    [-1.4, -1.4],
    [1.4, -1.4],
    [-1.4, 1.4],
    [1.4, 1.4],
  ];
  for (const [x, z] of offsets) {
    const leg = new THREE.Mesh(legGeo, woodMat);
    leg.position.set(x, 4.6, z);
    leg.castShadow = true;
    g.add(leg);
  }

  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.35, 3.8), woodMat);
  deck.position.y = 6.2;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.2, 4), thatchMat);
  roof.position.y = 9.9;
  roof.rotation.y = Math.PI * 0.25;
  roof.castShadow = true;
  g.add(roof);

  return g;
}

function buildIslanderMesh(role: 'guard' | 'villager' | 'elder'): {
  group: THREE.Group;
  legs: THREE.Mesh[];
  arms: THREE.Mesh[];
} {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xa47452, roughness: 0.78 });
  const clothColor = role === 'guard' ? 0x6d3024 : role === 'elder' ? 0xd0c2a8 : 0x5c5340;
  const clothMat = new THREE.MeshStandardMaterial({ color: clothColor, roughness: 0.92 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1915, roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4b3320, roughness: 0.85 });

  // Torso tunic
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.78, 0.32), clothMat);
  torso.position.y = 1.28;
  torso.castShadow = true;
  g.add(torso);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), skinMat);
  head.position.y = 1.88;
  head.castShadow = true;
  g.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hair.position.y = 1.91;
  g.add(hair);

  // Legs
  const legGeo = new THREE.BoxGeometry(0.18, 0.88, 0.18);
  legGeo.translate(0, -0.44, 0);
  const legL = new THREE.Mesh(legGeo, skinMat);
  legL.position.set(-0.14, 0.88, 0);
  legL.castShadow = true;
  const legR = legL.clone();
  legR.position.x = 0.14;
  g.add(legL, legR);

  // Arms
  const armGeo = new THREE.BoxGeometry(0.14, 0.68, 0.14);
  armGeo.translate(0, -0.34, 0);
  const armL = new THREE.Mesh(armGeo, skinMat);
  armL.position.set(-0.36, 1.56, 0);
  armL.castShadow = true;
  const armR = armL.clone();
  armR.position.x = 0.36;
  g.add(armL, armR);

  // Guard carries a wooden spear
  if (role === 'guard') {
    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 2.35, 6), woodMat);
    spear.position.set(0.42, 1.22, 0.14);
    spear.castShadow = true;
    g.add(spear);
  }

  return { group: g, legs: [legL, legR], arms: [armL, armR] };
}

/**
 * Builds the secluded northern inland settlement of islanders who have never
 * seen the outside world: thatched timber huts, central bonfire with tall
 * rising smoke plume visible from afar, watchtowers, perimeter torches,
 * and patrolling/curious human AI reacting to sound and intrusion.
 */
export function createVillageSystem(scene: THREE.Scene, terrain: TerrainSystem): VillageSystem {
  const rng = createRng(WORLD_CONFIG.seed + 1440);
  const center = terrain.villageCenter;

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.92 });
  const thatchMat = new THREE.MeshStandardMaterial({ color: 0x8f7446, roughness: 0.96 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x16120e, roughness: 0.98 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5b5852, roughness: 0.9 });

  const villageGroup = new THREE.Group();
  villageGroup.name = 'IsolatedVillage';
  scene.add(villageGroup);

  // Central bonfire ring & flickering point light
  const fireLight = new THREE.PointLight(0xff8e36, 18, 42, 1.5);
  fireLight.position.set(center.x, center.y + 2.2, center.z);
  villageGroup.add(fireLight);

  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.6, 8), flameMat);
  flame.position.set(center.x, center.y + 1.1, center.z);
  villageGroup.add(flame);

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), stoneMat);
    stone.position.set(center.x + Math.cos(a) * 1.9, center.y + 0.2, center.z + Math.sin(a) * 1.9);
    villageGroup.add(stone);
  }

  // Ring of 6 huts around the central gathering fire
  const hutAngles = [0.2, 1.15, 2.15, 3.3, 4.35, 5.25];
  hutAngles.forEach((a, i) => {
    const dist = 19 + (i % 2) * 5;
    const hx = center.x + Math.cos(a) * dist;
    const hz = center.z + Math.sin(a) * dist;
    const hy = terrain.getHeight(hx, hz);
    const hut = buildHut(woodMat, thatchMat, darkMat);
    hut.position.set(hx, hy - 0.15, hz);
    hut.rotation.y = Math.atan2(center.x - hx, center.z - hz);
    villageGroup.add(hut);
  });

  // Two perimeter watchtowers overlooking the southern & western approaches
  const towerPositions: [number, number][] = [
    [center.x - 24, center.z + 32],
    [center.x + 28, center.z + 24],
  ];
  for (const [tx, tz] of towerPositions) {
    const tower = buildWatchtower(woodMat, thatchMat);
    tower.position.set(tx, terrain.getHeight(tx, tz) - 0.2, tz);
    villageGroup.add(tower);
  }

  // Tall rising smoke plume from the central bonfire so players can spot the village from the hills
  const smokePuffs: SmokePuff[] = [];
  const smokeGeo = new THREE.SphereGeometry(1.1, 7, 7);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xd0d4d8,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Mesh(smokeGeo, smokeMat);
    const origin = new THREE.Vector3(center.x, center.y + 2.5, center.z);
    m.position.copy(origin);
    villageGroup.add(m);
    smokePuffs.push({
      mesh: m,
      origin,
      speedY: 4.5 + rng() * 2.2,
      driftX: 1.4 + rng() * 0.8,
      driftZ: -0.6 + rng() * 0.9,
      age: (i / 24) * 18,
      maxAge: 18,
    });
  }

  // Wooden torches lining the southern entrance path
  const torchFlameMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const zOff = 14 + Math.floor(i / 2) * 11;
    const tx = center.x + side * 6.5;
    const tz = center.z + zOff;
    const ty = terrain.getHeight(tx, tz);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 6), woodMat);
    post.position.set(tx, ty + 1.1, tz);
    villageGroup.add(post);
    const tf = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), torchFlameMat);
    tf.position.set(tx, ty + 2.3, tz);
    villageGroup.add(tf);
    if (i < 2) {
      const tl = new THREE.PointLight(0xff9b40, 6, 16);
      tl.position.set(tx, ty + 2.5, tz);
      villageGroup.add(tl);
    }
  }

  // Spawn isolated islanders (guards, villagers, elder)
  const islanders: IslanderEntity[] = [];
  const roles: ('guard' | 'villager' | 'elder')[] = [
    'elder',
    'guard',
    'guard',
    'guard',
    'guard',
    'villager',
    'villager',
    'villager',
    'villager',
    'villager',
  ];

  roles.forEach((role, i) => {
    const built = buildIslanderMesh(role);
    const a = (i / roles.length) * Math.PI * 2;
    const dist = role === 'elder' ? 5.5 : role === 'guard' ? 25 : 13;
    const x = center.x + Math.cos(a) * dist;
    const z = center.z + Math.sin(a) * dist;
    const y = terrain.getHeight(x, z);
    built.group.position.set(x, y, z);
    villageGroup.add(built.group);

    islanders.push({
      group: built.group,
      legs: built.legs,
      arms: built.arms,
      position: new THREE.Vector3(x, y, z),
      homePos: new THREE.Vector3(x, y, z),
      patrolTarget: new THREE.Vector3(x, y, z),
      yaw: Math.atan2(center.x - x, center.z - z),
      role,
      walkPhase: rng() * Math.PI * 2,
      waitTimer: rng() * 3,
      alerted: false,
    });
  });

  let discovered = false;
  let alertLevel = 0;
  let hostileToastCooldown = 0;

  const alertGunshot = (origin: THREE.Vector3) => {
    const dist = Math.hypot(origin.x - center.x, origin.z - center.z);
    if (dist < 160) {
      alertLevel = clamp(alertLevel + 0.55, 0, 1);
    }
  };

  const update = (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerNoise: number,
    isNight: boolean,
    onDiscovered: () => void,
    onAlertHostile: (message: string) => void,
  ) => {
    // Flickering bonfire & torches
    fireLight.intensity = (isNight ? 28 : 14) + Math.sin(elapsed * 9.5) * 3.5 + Math.cos(elapsed * 14.3) * 2.0;
    flame.scale.y = 0.85 + Math.sin(elapsed * 11.0) * 0.18;

    // Update rising smoke plume
    for (const puff of smokePuffs) {
      puff.age += dt;
      if (puff.age >= puff.maxAge) puff.age = 0;
      const t = puff.age / puff.maxAge;
      puff.mesh.position.set(
        puff.origin.x + puff.driftX * puff.age + Math.sin(elapsed * 0.6 + puff.age) * 1.6 * t,
        puff.origin.y + puff.speedY * puff.age,
        puff.origin.z + puff.driftZ * puff.age,
      );
      puff.mesh.scale.setScalar(1.0 + t * 7.5);
    }

    // Discovery check
    const distToCenter = Math.hypot(playerPos.x - center.x, playerPos.z - center.z);
    if (!discovered && distToCenter < 68) {
      discovered = true;
      onDiscovered();
    }

    // Update islander AI
    let anySpotted = false;
    hostileToastCooldown = Math.max(0, hostileToastCooldown - dt);

    for (const npc of islanders) {
      const dist = Math.hypot(playerPos.x - npc.position.x, playerPos.z - npc.position.z);
      const sightRange = (isNight ? 22 : 38) * (0.65 + playerNoise * 0.55);

      if (dist < sightRange && distToCenter < 82) {
        anySpotted = true;
        npc.alerted = true;
        const desiredYaw = Math.atan2(playerPos.x - npc.position.x, playerPos.z - npc.position.z);
        npc.yaw += (desiredYaw - npc.yaw) * Math.min(1, dt * 4);
        npc.group.rotation.y = npc.yaw;

        // Guards cautiously walk toward the outsider
        if (npc.role === 'guard' && dist > 6.5 && alertLevel > 0.35) {
          npc.position.x += Math.sin(npc.yaw) * 3.8 * dt;
          npc.position.z += Math.cos(npc.yaw) * 3.8 * dt;
          npc.position.y = terrain.getHeight(npc.position.x, npc.position.z);
          npc.walkPhase += dt * 7.5;
          npc.legs[0].rotation.x = Math.sin(npc.walkPhase) * 0.45;
          npc.legs[1].rotation.x = -Math.sin(npc.walkPhase) * 0.45;
          npc.group.position.copy(npc.position);
        }
        continue;
      }

      npc.alerted = false;
      // Gentle patrol / gathering around village
      if (npc.waitTimer > 0) {
        npc.waitTimer -= dt;
        npc.legs[0].rotation.x *= 0.85;
        npc.legs[1].rotation.x *= 0.85;
        continue;
      }

      const dx = npc.patrolTarget.x - npc.position.x;
      const dz = npc.patrolTarget.z - npc.position.z;
      const pDist = Math.hypot(dx, dz);
      if (pDist < 1.2) {
        npc.waitTimer = 2.5 + rng() * 5;
        const r = npc.role === 'elder' ? 6 : npc.role === 'guard' ? 28 : 16;
        const ang = rng() * Math.PI * 2;
        npc.patrolTarget.set(
          center.x + Math.cos(ang) * r,
          0,
          center.z + Math.sin(ang) * r,
        );
      } else {
        const desiredYaw = Math.atan2(dx, dz);
        npc.yaw += (desiredYaw - npc.yaw) * Math.min(1, dt * 3.5);
        npc.position.x += Math.sin(npc.yaw) * 1.9 * dt;
        npc.position.z += Math.cos(npc.yaw) * 1.9 * dt;
        npc.position.y = terrain.getHeight(npc.position.x, npc.position.z);
        npc.walkPhase += dt * 4.5;
        npc.legs[0].rotation.x = Math.sin(npc.walkPhase) * 0.3;
        npc.legs[1].rotation.x = -Math.sin(npc.walkPhase) * 0.3;
        npc.group.position.copy(npc.position);
        npc.group.rotation.y = npc.yaw;
      }
    }

    if (anySpotted) {
      alertLevel = clamp(alertLevel + (0.22 + playerNoise * 0.25) * dt, 0, 1);
      if (alertLevel > 0.72 && hostileToastCooldown <= 0) {
        hostileToastCooldown = 8;
        onAlertHostile('The islanders have spotted an outsider!');
      }
    } else {
      alertLevel = clamp(alertLevel - 0.14 * dt, 0, 1);
    }
  };

  return {
    get discovered() {
      return discovered;
    },
    get alertLevel() {
      return alertLevel;
    },
    alertGunshot,
    getFootprints: (out) => {
      for (const npc of islanders) {
        out.push({ x: npc.position.x, z: npc.position.z, width: 1.1, length: 1.1, yaw: 0 });
      }
    },
    update,
  };
}
