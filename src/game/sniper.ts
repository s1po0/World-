import * as THREE from 'three';
import { clamp } from '../core/noise';
import type { TerrainSystem } from '../world/terrain';

export interface HitTarget {
  id: string;
  position: THREE.Vector3;
  radius: number;
  headOffset?: THREE.Vector3;
  headRadius?: number;
  onHit: (damage: number, isHeadshot: boolean, hitPoint: THREE.Vector3) => void;
}

export interface BulletEvent {
  position: THREE.Vector3;
  isHeadshot: boolean;
  targetId: string | null;
}

export interface SniperSystem {
  rifleGroup: THREE.Group;
  scoped: boolean;
  binoculars: boolean;
  holdingBreath: boolean;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  rangeMeters: number | null;
  windSpeed: number;
  windDirection: THREE.Vector2;
  onShotFired?: (origin: THREE.Vector3) => void;
  onBulletHit?: (ev: BulletEvent) => void;
  onGroundImpact?: (position: THREE.Vector3) => void;
  registerTargetsProvider: (fn: () => HitTarget[]) => void;
  toggleNightVision?: () => void;
  update: (dt: number, elapsed: number, isLocked: boolean, baseFov?: number) => void;
}

interface ActiveProjectile {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  mesh: THREE.Mesh;
}

interface ImpactParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

/**
 * High-detail procedural bolt-action sniper rifle mounted to the player camera,
 * featuring realistic scope zoom, breathing sway, hold-breath stabilization,
 * bolt recoil, muzzle flash, ballistic bullet drop, wind drift, and laser rangefinder.
 */
export function createSniperSystem(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  terrain: TerrainSystem,
): SniperSystem {
  const rifleGroup = new THREE.Group();
  rifleGroup.name = 'SniperRifle';

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x4b301d,
    roughness: 0.72,
    metalness: 0.04,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x22262b,
    roughness: 0.32,
    metalness: 0.88,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x0b2a3c,
    roughness: 0.08,
    metalness: 0.95,
    emissive: 0x082233,
    emissiveIntensity: 0.4,
  });

  // Wooden chassis & stock
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.72), woodMat);
  stock.position.set(0, -0.02, 0.08);
  rifleGroup.add(stock);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.075), woodMat);
  grip.position.set(0, -0.09, 0.22);
  grip.rotation.x = 0.28;
  rifleGroup.add(grip);

  // Heavy fluted steel receiver & barrel
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.075, 0.34), steelMat);
  receiver.position.set(0, 0.035, -0.02);
  rifleGroup.add(receiver);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.021, 0.88, 12), steelMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.042, -0.58);
  rifleGroup.add(barrel);

  // Suppressor / muzzle brake
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.11, 10), steelMat);
  brake.rotation.x = Math.PI / 2;
  brake.position.set(0, 0.042, -1.03);
  rifleGroup.add(brake);

  // Bolt handle
  const boltStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8), steelMat);
  boltStem.rotation.z = Math.PI / 2;
  boltStem.position.set(0.052, 0.04, 0.07);
  rifleGroup.add(boltStem);
  const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), steelMat);
  boltKnob.position.set(0.088, 0.04, 0.07);
  rifleGroup.add(boltKnob);

  // Optics scope + rings
  const mount1 = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 0.028), steelMat);
  mount1.position.set(0, 0.09, -0.1);
  const mount2 = mount1.clone();
  mount2.position.set(0, 0.09, 0.04);
  rifleGroup.add(mount1, mount2);

  const scopeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.34, 16), steelMat);
  scopeBody.rotation.x = Math.PI / 2;
  scopeBody.position.set(0, 0.125, -0.04);
  rifleGroup.add(scopeBody);

  const scopeFront = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.026, 0.09, 16), steelMat);
  scopeFront.rotation.x = Math.PI / 2;
  scopeFront.position.set(0, 0.125, -0.23);
  rifleGroup.add(scopeFront);

  const scopeLens = new THREE.Mesh(new THREE.CircleGeometry(0.033, 16), lensMat);
  scopeLens.position.set(0, 0.125, -0.276);
  scopeLens.rotation.y = Math.PI;
  rifleGroup.add(scopeLens);

  // Bipod folded under handguard
  const bipodL = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.28, 6), steelMat);
  bipodL.rotation.x = Math.PI / 2 - 0.15;
  bipodL.position.set(-0.03, -0.015, -0.45);
  const bipodR = bipodL.clone();
  bipodR.position.x = 0.03;
  rifleGroup.add(bipodL, bipodR);

  // Muzzle flash light & core sprite
  const muzzleLight = new THREE.PointLight(0xffb454, 0, 14);
  muzzleLight.position.set(0, 0.042, -1.12);
  rifleGroup.add(muzzleLight);

  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.34, 8),
    new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0.042, -1.24);
  rifleGroup.add(muzzleFlash);

  // Default hip-fire resting transform relative to camera
  rifleGroup.position.set(0.26, -0.24, -0.42);
  camera.add(rifleGroup);

  let scoped = false;
  let binoculars = false;
  let holdingBreath = false;
  let ammo = 5;
  const maxAmmo = 5;
  let reloading = false;
  let reloadTimer = 0;
  let fireCooldown = 0;
  let recoilOffset = 0;
  let recoilPitch = 0;
  let flashTimer = 0;
  let rangeMeters: number | null = null;
  let windSpeed = 2.4;
  const windDirection = new THREE.Vector2(0.86, 0.5).normalize();

  const keys = new Set<string>();
  const projectiles: ActiveProjectile[] = [];
  const particles: ImpactParticle[] = [];
  let targetsProvider: () => HitTarget[] = () => [];

  const tracerGeo = new THREE.SphereGeometry(0.06, 6, 6);
  const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffdf99 });
  const dustGeo = new THREE.SphereGeometry(0.11, 5, 5);
  const dustMat = new THREE.MeshBasicMaterial({ color: 0xbfa88a, transparent: true, opacity: 0.72 });
  const bloodMat = new THREE.MeshBasicMaterial({ color: 0x8f1d1d, transparent: true, opacity: 0.85 });

  const spawnImpact = (pos: THREE.Vector3, isBlood: boolean) => {
    const count = isBlood ? 7 : 6;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(dustGeo, isBlood ? bloodMat : dustMat);
      m.position.copy(pos);
      m.scale.setScalar(0.6 + Math.random() * 0.8);
      scene.add(m);
      particles.push({
        mesh: m,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 4.5,
          1.5 + Math.random() * 3.8,
          (Math.random() - 0.5) * 4.5,
        ),
        life: 0.5 + Math.random() * 0.35,
      });
    }
  };

  const fire = () => {
    if (reloading || fireCooldown > 0 || binoculars) return;
    if (ammo <= 0) {
      startReload();
      return;
    }

    ammo -= 1;
    fireCooldown = 1.05; // Bolt-action cycle delay
    recoilOffset = 0.14;
    recoilPitch = 0.055;
    flashTimer = 0.065;

    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3(0, 0, -1);
    camera.getWorldPosition(origin);
    dir.applyQuaternion(camera.quaternion).normalize();

    // Slight natural hip-fire dispersion; razor-accurate when scoped
    if (!scoped) {
      dir.x += (Math.random() - 0.5) * 0.012;
      dir.y += (Math.random() - 0.5) * 0.012;
      dir.normalize();
    }

    const muzzleSpeed = 235; // Scaled for readable drop across 60..400m island ranges
    const projMesh = new THREE.Mesh(tracerGeo, tracerMat);
    projMesh.position.copy(origin).addScaledVector(dir, 1.4);
    scene.add(projMesh);

    projectiles.push({
      position: projMesh.position.clone(),
      velocity: dir.multiplyScalar(muzzleSpeed),
      life: 3.2,
      mesh: projMesh,
    });

    system.onShotFired?.(origin);
    if (ammo === 0) {
      window.setTimeout(() => startReload(), 650);
    }
  };

  const startReload = () => {
    if (reloading || ammo >= maxAmmo) return;
    reloading = true;
    reloadTimer = 1.75;
    scoped = false;
  };

  const onMouseDown = (e: MouseEvent) => {
    if (!document.pointerLockElement) return;
    if (e.button === 0) {
      fire();
    } else if (e.button === 2) {
      e.preventDefault();
      if (!reloading) {
        scoped = !scoped;
        if (scoped) binoculars = false;
      }
    }
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    keys.add(e.code);
    if (e.code === 'KeyR') startReload();
    if (e.code === 'KeyB') {
      binoculars = !binoculars;
      if (binoculars) scoped = false;
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };

  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const rayPoint = new THREE.Vector3();
  const segDelta = new THREE.Vector3();
  const toTarget = new THREE.Vector3();

  const updateRangefinder = () => {
    if (!scoped && !binoculars) {
      rangeMeters = null;
      return;
    }
    camera.getWorldPosition(rayOrigin);
    rayDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    let hitDist: number | null = null;
    for (let d = 8; d <= 520; d += 4) {
      rayPoint.copy(rayOrigin).addScaledVector(rayDir, d);
      if (rayPoint.y <= terrain.getHeight(rayPoint.x, rayPoint.z)) {
        hitDist = d;
        break;
      }
    }
    rangeMeters = hitDist;
  };

  const system: SniperSystem = {
    rifleGroup,
    get scoped() {
      return scoped;
    },
    get binoculars() {
      return binoculars;
    },
    get holdingBreath() {
      return holdingBreath;
    },
    get ammo() {
      return ammo;
    },
    maxAmmo,
    get reloading() {
      return reloading;
    },
    get rangeMeters() {
      return rangeMeters;
    },
    get windSpeed() {
      return windSpeed;
    },
    windDirection,
    registerTargetsProvider: (fn) => {
      targetsProvider = fn;
    },
    update: (dt, elapsed, isLocked, baseFov = 62) => {
      // Gently evolving coastal wind
      windSpeed = 2.6 + Math.sin(elapsed * 0.17) * 1.4 + Math.cos(elapsed * 0.07) * 0.8;

      if (fireCooldown > 0) fireCooldown = Math.max(0, fireCooldown - dt);
      if (reloading) {
        reloadTimer -= dt;
        if (reloadTimer <= 0) {
          reloading = false;
          ammo = maxAmmo;
        }
      }

      holdingBreath =
        isLocked && (scoped || binoculars) && (keys.has('ShiftLeft') || keys.has('ShiftRight'));

      // Smooth optical zoom transition
      const targetFov = binoculars ? 14 : scoped ? 16 : baseFov;
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 11);
      camera.updateProjectionMatrix();

      // Hide physical rifle mesh when looking cleanly through scope/binoculars
      rifleGroup.visible = !scoped && !binoculars;

      // Recoil & breathing sway animation
      recoilOffset += (0 - recoilOffset) * Math.min(1, dt * 9);
      recoilPitch += (0 - recoilPitch) * Math.min(1, dt * 7);

      const swayScale = holdingBreath ? 0.00025 : scoped ? 0.0014 : 0.003;
      const swayX = Math.sin(elapsed * 1.35) * swayScale;
      const swayY = Math.cos(elapsed * 1.9) * swayScale * 0.8;

      if (scoped && isLocked) {
        camera.rotation.x += swayY * 0.6;
        camera.rotation.y += swayX * 0.5;
      }

      rifleGroup.position.set(
        0.25 + swayX * 2.2,
        -0.19 + swayY * 2.2 - (reloading ? 0.11 : 0),
        -0.46 + recoilOffset,
      );
      rifleGroup.rotation.set(recoilPitch - (reloading ? 0.35 : 0), 0, 0);

      // Muzzle flash decay
      if (flashTimer > 0) {
        flashTimer -= dt;
        muzzleLight.intensity = 14 * (flashTimer / 0.065);
        (muzzleFlash.material as THREE.MeshBasicMaterial).opacity = 0.9 * (flashTimer / 0.065);
      } else {
        muzzleLight.intensity = 0;
        (muzzleFlash.material as THREE.MeshBasicMaterial).opacity = 0;
      }

      updateRangefinder();

      // Ballistic projectile simulation (gravity drop + wind drift + hit detection)
      const targets = targetsProvider();
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.life -= dt;
        const prevX = p.position.x;
        const prevY = p.position.y;
        const prevZ = p.position.z;

        // Gravity drop + lateral wind acceleration
        p.velocity.y -= 9.81 * dt * 1.6;
        p.velocity.x += windDirection.x * windSpeed * 1.35 * dt;
        p.velocity.z += windDirection.y * windSpeed * 1.35 * dt;

        p.position.addScaledVector(p.velocity, dt);
        p.mesh.position.copy(p.position);

        let hit = false;
        segDelta.set(p.position.x - prevX, p.position.y - prevY, p.position.z - prevZ);
        const segLenSq = Math.max(0.0001, segDelta.lengthSq());

        for (const t of targets) {
          // Check headshot sphere first if provided
          if (t.headOffset && t.headRadius) {
            const hx = t.position.x + t.headOffset.x;
            const hy = t.position.y + t.headOffset.y;
            const hz = t.position.z + t.headOffset.z;
            toTarget.set(hx - prevX, hy - prevY, hz - prevZ);
            const proj = clamp(toTarget.dot(segDelta) / segLenSq, 0, 1);
            const cx = prevX + segDelta.x * proj;
            const cy = prevY + segDelta.y * proj;
            const cz = prevZ + segDelta.z * proj;
            if (Math.hypot(cx - hx, cy - hy, cz - hz) <= t.headRadius + 0.14) {
              const hp = new THREE.Vector3(cx, cy, cz);
              t.onHit(120, true, hp);
              spawnImpact(hp, true);
              system.onBulletHit?.({ position: hp, isHeadshot: true, targetId: t.id });
              hit = true;
              break;
            }
          }

          // Body hit check
          toTarget.set(t.position.x - prevX, t.position.y - prevY, t.position.z - prevZ);
          const proj = clamp(toTarget.dot(segDelta) / segLenSq, 0, 1);
          const cx = prevX + segDelta.x * proj;
          const cy = prevY + segDelta.y * proj;
          const cz = prevZ + segDelta.z * proj;
          if (Math.hypot(cx - t.position.x, cy - t.position.y, cz - t.position.z) <= t.radius + 0.12) {
            const hp = new THREE.Vector3(cx, cy, cz);
            t.onHit(65, false, hp);
            spawnImpact(hp, true);
            system.onBulletHit?.({ position: hp, isHeadshot: false, targetId: t.id });
            hit = true;
            break;
          }
        }

        // Terrain impact check
        if (!hit && p.position.y <= terrain.getHeight(p.position.x, p.position.z)) {
          spawnImpact(p.position, false);
          system.onGroundImpact?.(p.position);
          hit = true;
        }

        if (hit || p.life <= 0) {
          scene.remove(p.mesh);
          projectiles.splice(i, 1);
        }
      }

      // Impact particle decay
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.life -= dt;
        pt.velocity.y -= 9.8 * dt;
        pt.mesh.position.addScaledVector(pt.velocity, dt);
        pt.mesh.scale.multiplyScalar(0.96);
        if (pt.life <= 0) {
          scene.remove(pt.mesh);
          particles.splice(i, 1);
        }
      }
    },
  };

  return system;
}
