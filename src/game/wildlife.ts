import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { clamp, createRng } from '../core/noise';
import type { GroundSpot } from '../fx/contactShadows';
import type { TerrainSystem } from '../world/terrain';
import type { HitTarget } from './sniper';

export type AnimalSpecies = 'deer' | 'wolf' | 'boar';

interface AnimalEntity {
  id: string;
  species: AnimalSpecies;
  group: THREE.Group;
  legs: THREE.Mesh[];
  position: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  state: 'wander' | 'graze' | 'flee' | 'chase';
  stateTimer: number;
  targetPos: THREE.Vector3;
  walkPhase: number;
  attackCooldown: number;
  bloodTrailTimer: number;
  wounded: boolean;
  respawnTimer: number;
  points: number;
}

interface BirdEntity {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  angle: number;
  speed: number;
  height: number;
  flapPhase: number;
}

export interface WildlifeSystem {
  getHitTargets: () => HitTarget[];
  /** Appends where each living animal stands */
  getFootprints: (out: GroundSpot[]) => void;
  alertGunshot: (origin: THREE.Vector3) => void;
  update: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerNoise: number,
    isNight: boolean,
    onPlayerAttacked: (damage: number) => void,
    onKill: (species: AnimalSpecies, isHeadshot: boolean, points: number, dist: number) => void,
  ) => void;
}

function buildDeerMesh(): { group: THREE.Group; legs: THREE.Mesh[] } {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0x8b6239, roughness: 0.9 });
  const belly = new THREE.MeshStandardMaterial({ color: 0xcbb394, roughness: 0.92 });
  const antlerMat = new THREE.MeshStandardMaterial({ color: 0xdfd3bf, roughness: 0.78 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 1.55), fur);
  body.position.set(0, 1.18, 0);
  body.castShadow = true;
  g.add(body);

  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.68, 0.34), fur);
  neck.position.set(0, 1.58, 0.68);
  neck.rotation.x = 0.35;
  neck.castShadow = true;
  g.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.52), fur);
  head.position.set(0, 1.92, 0.92);
  head.castShadow = true;
  g.add(head);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.16), belly);
  tail.position.set(0, 1.24, -0.82);
  g.add(tail);

  // Antlers
  const antL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.55, 5), antlerMat);
  antL.position.set(-0.18, 2.24, 0.85);
  antL.rotation.set(-0.25, 0, 0.45);
  const antR = antL.clone();
  antR.position.x = 0.18;
  antR.rotation.z = -0.45;
  g.add(antL, antR);

  const legs: THREE.Mesh[] = [];
  const legGeo = new THREE.BoxGeometry(0.14, 0.98, 0.14);
  legGeo.translate(0, -0.49, 0);
  const coords = [
    [-0.22, 0.98, 0.52],
    [0.22, 0.98, 0.52],
    [-0.22, 0.98, -0.52],
    [0.22, 0.98, -0.52],
  ];
  for (const [x, y, z] of coords) {
    const leg = new THREE.Mesh(legGeo, fur);
    leg.position.set(x, y, z);
    leg.castShadow = true;
    g.add(leg);
    legs.push(leg);
  }
  return { group: g, legs };
}

function buildWolfMesh(): { group: THREE.Group; legs: THREE.Mesh[] } {
  const g = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({ color: 0x4b4e54, roughness: 0.92 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffc857 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.5, 1.32), coat);
  body.position.set(0, 0.78, 0);
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.46), coat);
  head.position.set(0, 1.0, 0.72);
  head.castShadow = true;
  g.add(head);

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.03, 5, 5), eyeMat);
  eyeL.position.set(-0.1, 1.06, 0.94);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.1;
  g.add(eyeL, eyeR);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.58), coat);
  tail.position.set(0, 0.84, -0.84);
  tail.rotation.x = -0.35;
  g.add(tail);

  const legs: THREE.Mesh[] = [];
  const legGeo = new THREE.BoxGeometry(0.12, 0.64, 0.12);
  legGeo.translate(0, -0.32, 0);
  const coords = [
    [-0.19, 0.64, 0.45],
    [0.19, 0.64, 0.45],
    [-0.19, 0.64, -0.45],
    [0.19, 0.64, -0.45],
  ];
  for (const [x, y, z] of coords) {
    const leg = new THREE.Mesh(legGeo, coat);
    leg.position.set(x, y, z);
    leg.castShadow = true;
    g.add(leg);
    legs.push(leg);
  }
  return { group: g, legs };
}

function buildBoarMesh(): { group: THREE.Group; legs: THREE.Mesh[] } {
  const g = new THREE.Group();
  const hide = new THREE.MeshStandardMaterial({ color: 0x3b2d26, roughness: 0.95 });
  const tuskMat = new THREE.MeshStandardMaterial({ color: 0xe6dac5, roughness: 0.6 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.64, 1.24), hide);
  body.position.set(0, 0.68, 0);
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.48), hide);
  head.position.set(0, 0.66, 0.72);
  head.castShadow = true;
  g.add(head);

  const tuskL = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.22, 5), tuskMat);
  tuskL.rotation.x = Math.PI * 0.45;
  tuskL.position.set(-0.18, 0.56, 0.98);
  const tuskR = tuskL.clone();
  tuskR.position.x = 0.18;
  g.add(tuskL, tuskR);

  const legs: THREE.Mesh[] = [];
  const legGeo = new THREE.BoxGeometry(0.14, 0.44, 0.14);
  legGeo.translate(0, -0.22, 0);
  const coords = [
    [-0.24, 0.44, 0.38],
    [0.24, 0.44, 0.38],
    [-0.24, 0.44, -0.38],
    [0.24, 0.44, -0.38],
  ];
  for (const [x, y, z] of coords) {
    const leg = new THREE.Mesh(legGeo, hide);
    leg.position.set(x, y, z);
    leg.castShadow = true;
    g.add(leg);
    legs.push(leg);
  }
  return { group: g, legs };
}

export function createWildlifeSystem(scene: THREE.Scene, terrain: TerrainSystem): WildlifeSystem {
  const rng = createRng(WORLD_CONFIG.seed + 888);
  const animals: AnimalEntity[] = [];
  const bloodMarks: THREE.Mesh[] = [];
  const bloodGeo = new THREE.CircleGeometry(0.24, 7);
  bloodGeo.rotateX(-Math.PI / 2);
  const bloodMat = new THREE.MeshBasicMaterial({
    color: 0x6e1010,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });

  let pendingKillCallback:
    | ((species: AnimalSpecies, isHeadshot: boolean, points: number, dist: number) => void)
    | null = null;
  let lastPlayerPos = new THREE.Vector3();

  const pickSpawnPos = (minDistFromSpawn = 48): THREE.Vector3 => {
    for (let i = 0; i < 80; i++) {
      const x = (rng() * 2 - 1) * WORLD_CONFIG.islandRadius * 0.82;
      const z = (rng() * 2 - 1) * WORLD_CONFIG.islandRadius * 0.82;
      const y = terrain.getHeight(x, z);
      if (y < 4.5 || y > 52) continue;
      if (Math.hypot(x - terrain.spawnPoint.x, z - terrain.spawnPoint.z) < minDistFromSpawn) continue;
      if (Math.hypot(x - terrain.villageCenter.x, z - terrain.villageCenter.z) < 62) continue;
      return new THREE.Vector3(x, y, z);
    }
    return new THREE.Vector3(40, terrain.getHeight(40, 260), 260);
  };

  const spawnList: AnimalSpecies[] = [
    ...Array<AnimalSpecies>(14).fill('deer'),
    ...Array<AnimalSpecies>(7).fill('wolf'),
    ...Array<AnimalSpecies>(9).fill('boar'),
  ];

  spawnList.forEach((species, idx) => {
    const built =
      species === 'deer'
        ? buildDeerMesh()
        : species === 'wolf'
          ? buildWolfMesh()
          : buildBoarMesh();

    const pos = pickSpawnPos(idx < 4 ? 38 : 65);
    built.group.position.copy(pos);
    scene.add(built.group);

    const maxHp = species === 'deer' ? 90 : species === 'wolf' ? 110 : 125;
    const points = species === 'deer' ? 120 : species === 'wolf' ? 220 : 160;

    animals.push({
      id: `${species}-${idx}`,
      species,
      group: built.group,
      legs: built.legs,
      position: pos,
      yaw: rng() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      alive: true,
      state: 'wander',
      stateTimer: 2 + rng() * 5,
      targetPos: pickSpawnPos(30),
      walkPhase: rng() * Math.PI * 2,
      attackCooldown: 0,
      bloodTrailTimer: 0,
      wounded: false,
      respawnTimer: 0,
      points,
    });
  });

  // Soaring atmospheric sea/mountain birds
  const birds: BirdEntity[] = [];
  const birdMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.85, side: THREE.DoubleSide });
  const wingGeo = new THREE.PlaneGeometry(1.1, 0.36);
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    const wingL = new THREE.Mesh(wingGeo, birdMat);
    wingL.position.x = -0.55;
    const wingR = new THREE.Mesh(wingGeo, birdMat);
    wingR.position.x = 0.55;
    g.add(wingL, wingR);
    scene.add(g);

    birds.push({
      group: g,
      wingL,
      wingR,
      center: new THREE.Vector3((rng() - 0.5) * 420, 0, (rng() - 0.5) * 420),
      radius: 45 + rng() * 85,
      angle: rng() * Math.PI * 2,
      speed: 0.16 + rng() * 0.22,
      height: 55 + rng() * 55,
      flapPhase: rng() * Math.PI * 2,
    });
  }

  const leaveBloodMark = (pos: THREE.Vector3) => {
    const m = new THREE.Mesh(bloodGeo, bloodMat);
    m.position.set(pos.x, terrain.getSurfaceHeight(pos.x, pos.z) + 0.18, pos.z);
    scene.add(m);
    bloodMarks.push(m);
    if (bloodMarks.length > 60) {
      const old = bloodMarks.shift()!;
      scene.remove(old);
    }
  };

  const getHitTargets = (): HitTarget[] => {
    const list: HitTarget[] = [];
    for (const a of animals) {
      if (!a.alive) continue;
      const bodyHeight = a.species === 'deer' ? 1.15 : a.species === 'wolf' ? 0.78 : 0.72;
      const headOffset =
        a.species === 'deer'
          ? new THREE.Vector3(Math.sin(a.yaw) * 0.9, 0.78, Math.cos(a.yaw) * 0.9)
          : new THREE.Vector3(Math.sin(a.yaw) * 0.65, 0.24, Math.cos(a.yaw) * 0.65);

      list.push({
        id: a.id,
        position: new THREE.Vector3(a.position.x, a.position.y + bodyHeight, a.position.z),
        radius: a.species === 'deer' ? 0.85 : 0.72,
        headOffset,
        headRadius: 0.36,
        onHit: (damage, isHeadshot) => {
          if (!a.alive) return;
          a.hp -= damage;
          a.wounded = true;
          leaveBloodMark(a.position);
          if (a.hp <= 0) {
            a.alive = false;
            a.respawnTimer = 45;
            // Dramatic fall to the side
            a.group.rotation.z = Math.PI * 0.48;
            a.group.position.y = terrain.getHeight(a.position.x, a.position.z) + 0.35;
            const dist = a.position.distanceTo(lastPlayerPos);
            const bonus = isHeadshot ? Math.round(a.points * 1.5) : a.points;
            pendingKillCallback?.(a.species, isHeadshot, bonus, dist);
          } else {
            a.state = a.species === 'wolf' ? 'chase' : 'flee';
            a.stateTimer = 10;
          }
        },
      });
    }
    return list;
  };

  const getFootprints = (out: GroundSpot[]) => {
    for (const a of animals) {
      if (!a.alive) continue;
      const width = a.species === 'wolf' ? 1.1 : 1.35;
      const length = a.species === 'deer' ? 2.3 : 2.0;
      const speed = a.state === 'chase' || a.state === 'flee' ? 8.5 : a.state === 'wander' ? 2.2 : 0;
      out.push({ x: a.position.x, z: a.position.z, width, length, yaw: a.yaw, speed });
    }
  };

  const alertGunshot = (origin: THREE.Vector3) => {
    for (const a of animals) {
      if (!a.alive) continue;
      const dist = a.position.distanceTo(origin);
      if (dist < 170) {
        if (a.species === 'wolf' && dist < 85) {
          a.state = 'chase';
          a.stateTimer = 14;
        } else {
          a.state = 'flee';
          a.stateTimer = 9 + rng() * 5;
          const awayX = a.position.x - origin.x;
          const awayZ = a.position.z - origin.z;
          const len = Math.max(1, Math.hypot(awayX, awayZ));
          a.targetPos.set(
            clamp(a.position.x + (awayX / len) * 110, -560, 560),
            0,
            clamp(a.position.z + (awayZ / len) * 110, -560, 560),
          );
        }
      }
    }
  };

  const update = (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerNoise: number,
    isNight: boolean,
    onPlayerAttacked: (damage: number) => void,
    onKill: (species: AnimalSpecies, isHeadshot: boolean, points: number, dist: number) => void,
  ) => {
    pendingKillCallback = onKill;
    lastPlayerPos.copy(playerPos);

    for (const a of animals) {
      if (!a.alive) {
        a.respawnTimer -= dt;
        if (a.respawnTimer <= 0) {
          a.alive = true;
          a.hp = a.maxHp;
          a.wounded = false;
          a.state = 'wander';
          a.position.copy(pickSpawnPos(95));
          a.group.rotation.z = 0;
        }
        continue;
      }

      const distToPlayer = Math.hypot(a.position.x - playerPos.x, a.position.z - playerPos.z);
      const detectRadius = (isNight ? 48 : 34) * (0.45 + playerNoise * 0.95);

      if (a.species === 'wolf' && distToPlayer < detectRadius * (isNight ? 1.4 : 1.0)) {
        a.state = 'chase';
        a.stateTimer = 8;
      } else if (a.species !== 'wolf' && distToPlayer < detectRadius) {
        a.state = 'flee';
        a.stateTimer = 6;
        const ax = a.position.x - playerPos.x;
        const az = a.position.z - playerPos.z;
        const l = Math.max(1, Math.hypot(ax, az));
        a.targetPos.set(a.position.x + (ax / l) * 90, 0, a.position.z + (az / l) * 90);
      }

      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        if (a.state === 'wander') {
          a.state = 'graze';
          a.stateTimer = 2 + rng() * 4;
        } else {
          a.state = 'wander';
          a.stateTimer = 4 + rng() * 6;
          a.targetPos.copy(pickSpawnPos(30));
        }
      }

      if (a.wounded) {
        a.bloodTrailTimer -= dt;
        if (a.bloodTrailTimer <= 0) {
          a.bloodTrailTimer = 1.1;
          leaveBloodMark(a.position);
        }
      }

      let moveSpeed = 0;
      let goalX = a.targetPos.x;
      let goalZ = a.targetPos.z;

      if (a.state === 'chase') {
        goalX = playerPos.x;
        goalZ = playerPos.z;
        moveSpeed = 8.4;
        if (distToPlayer < 2.6) {
          a.attackCooldown -= dt;
          if (a.attackCooldown <= 0) {
            a.attackCooldown = 1.3;
            onPlayerAttacked(14);
          }
        }
      } else if (a.state === 'flee') {
        moveSpeed = a.species === 'deer' ? 9.8 : 7.8;
      } else if (a.state === 'wander') {
        moveSpeed = a.species === 'deer' ? 2.6 : 2.1;
      }

      if (moveSpeed > 0.1) {
        const dx = goalX - a.position.x;
        const dz = goalZ - a.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.5) {
          const desiredYaw = Math.atan2(dx, dz);
          let diff = desiredYaw - a.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.yaw += diff * Math.min(1, dt * 4.5);

          const nextX = a.position.x + Math.sin(a.yaw) * moveSpeed * dt;
          const nextZ = a.position.z + Math.cos(a.yaw) * moveSpeed * dt;
          const nextH = terrain.getHeight(nextX, nextZ);
          if (nextH > 1.5) {
            a.position.x = nextX;
            a.position.z = nextZ;
            a.position.y = nextH;
          } else {
            a.targetPos.copy(pickSpawnPos(40));
          }

          a.walkPhase += dt * moveSpeed * 1.9;
          const swing = Math.sin(a.walkPhase) * 0.45;
          a.legs[0].rotation.x = swing;
          a.legs[3].rotation.x = swing;
          a.legs[1].rotation.x = -swing;
          a.legs[2].rotation.x = -swing;
        }
      } else {
        for (const l of a.legs) l.rotation.x *= 0.88;
      }

      a.group.position.set(a.position.x, a.position.y, a.position.z);
      a.group.rotation.y = a.yaw;
    }

    // Update soaring birds
    for (const b of birds) {
      b.angle += b.speed * dt;
      b.flapPhase += dt * 7.5;
      const x = b.center.x + Math.cos(b.angle) * b.radius;
      const z = b.center.z + Math.sin(b.angle) * b.radius;
      const y = b.height + Math.sin(elapsed * 0.6 + b.angle) * 3.5;
      b.group.position.set(x, y, z);
      b.group.rotation.y = -b.angle;
      const flap = Math.sin(b.flapPhase) * 0.45;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }
  };

  return {
    getHitTargets,
    getFootprints,
    alertGunshot,
    update,
  };
}
