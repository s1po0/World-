import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { clamp } from '../core/noise';
import type { TerrainSystem } from '../world/terrain';

export interface PlayerState {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  crouching: boolean;
  sprinting: boolean;
  grounded: boolean;
  noiseLevel: number; // 0..1 — heard by wildlife & villagers
  score: number;
  kills: number;
  isLocked: boolean;
  speed: number;
  isInWater: boolean;
}

export interface PlayerController {
  state: PlayerState;
  camera: THREE.PerspectiveCamera;
  lock: () => void;
  unlock: () => void;
  damage: (amount: number) => void;
  heal: (amount: number) => void;
  addScore: (points: number, isKill?: boolean) => void;
  getForwardDirection: (target?: THREE.Vector3) => THREE.Vector3;
  update: (dt: number, elapsed: number, aimSlowdown?: number) => void;
  consumeFootstep: () => boolean;
}

export function createPlayerController(
  camera: THREE.PerspectiveCamera,
  domElement: HTMLElement,
  terrain: TerrainSystem,
  onLockChange?: (locked: boolean) => void,
): PlayerController {
  const spawn = terrain.spawnPoint;
  const state: PlayerState = {
    position: new THREE.Vector3(spawn.x, spawn.y + WORLD_CONFIG.eyeHeight, spawn.z),
    yaw: Math.atan2(spawn.x - terrain.villageCenter.x, spawn.z - terrain.villageCenter.z),
    pitch: 0.04,
    health: 100,
    maxHealth: 100,
    stamina: 100,
    maxStamina: 100,
    crouching: false,
    sprinting: false,
    grounded: true,
    noiseLevel: 0,
    score: 0,
    kills: 0,
    isLocked: false,
    speed: 0,
    isInWater: false,
  };

  camera.rotation.order = 'YXZ';
  camera.position.copy(state.position);

  const keys = new Set<string>();
  let velocityY = 0;
  let headBobPhase = 0;
  let lastFootstepSin = 0;
  let pendingFootstep = false;
  let currentEyeHeight: number = WORLD_CONFIG.eyeHeight;

  const onKeyDown = (e: KeyboardEvent) => {
    keys.add(e.code);
    if (e.code === 'KeyC') {
      state.crouching = !state.crouching;
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!state.isLocked) return;
    // Slight sensitivity scaling is applied externally via FOV ratio
    const sens = 0.0021 * (camera.fov / 62);
    state.yaw -= e.movementX * sens;
    state.pitch = clamp(state.pitch - e.movementY * sens, -Math.PI * 0.46, Math.PI * 0.46);
  };

  const onPointerLockChange = () => {
    state.isLocked = document.pointerLockElement === domElement;
    onLockChange?.(state.isLocked);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', onPointerLockChange);

  const lock = () => {
    if (document.pointerLockElement !== domElement) {
      domElement.requestPointerLock?.();
    }
  };

  const unlock = () => {
    if (document.pointerLockElement === domElement) {
      document.exitPointerLock?.();
    }
  };

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();

  const getForwardDirection = (target = new THREE.Vector3()) => {
    return target.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  };

  const damage = (amount: number) => {
    state.health = Math.max(0, state.health - amount);
  };

  const heal = (amount: number) => {
    state.health = Math.min(state.maxHealth, state.health + amount);
  };

  const addScore = (points: number, isKill = false) => {
    state.score += points;
    if (isKill) state.kills += 1;
  };

  const consumeFootstep = () => {
    if (pendingFootstep) {
      pendingFootstep = false;
      return true;
    }
    return false;
  };

  const update = (dt: number, elapsed: number, aimSlowdown = 1) => {
    let inputForward = 0;
    let inputRight = 0;
    if (state.isLocked) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) inputForward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) inputForward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) inputRight += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) inputRight -= 1;
    }

    const moving = inputForward !== 0 || inputRight !== 0;
    const wantsSprint =
      state.isLocked && (keys.has('ShiftLeft') || keys.has('ShiftRight')) && moving && !state.crouching && aimSlowdown > 0.9;

    if (wantsSprint && state.stamina > 2) {
      state.sprinting = true;
      state.stamina = Math.max(0, state.stamina - 22 * dt);
    } else {
      state.sprinting = false;
      state.stamina = Math.min(state.maxStamina, state.stamina + (moving ? 9 : 18) * dt);
    }

    const baseSpeed = state.crouching ? 3.2 : state.sprinting ? 10.6 : 6.1;
    const moveSpeed = baseSpeed * aimSlowdown * (state.isInWater ? 0.6 : 1);

    forward.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    right.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
    moveDir.set(0, 0, 0);
    if (moving) {
      moveDir.addScaledVector(forward, inputForward).addScaledVector(right, inputRight).normalize();
    }

    // Smooth terrain movement
    state.position.x += moveDir.x * moveSpeed * dt;
    state.position.z += moveDir.z * moveSpeed * dt;

    // Keep player inside outer island ocean boundary
    const distFromCenter = Math.hypot(state.position.x, state.position.z);
    const maxRadius = WORLD_CONFIG.islandRadius * 0.96;
    if (distFromCenter > maxRadius) {
      const pull = maxRadius / distFromCenter;
      state.position.x *= pull;
      state.position.z *= pull;
    }

    // Ground & ocean surface height constraint
    const terrainH = terrain.getHeight(state.position.x, state.position.z);
    state.isInWater = terrainH < WORLD_CONFIG.waterLevel - 0.15;
    const floorY = Math.max(terrainH, WORLD_CONFIG.waterLevel - 0.55);

    const targetEye = state.crouching ? 1.12 : WORLD_CONFIG.eyeHeight;
    currentEyeHeight += (targetEye - currentEyeHeight) * Math.min(1, dt * 10);

    // Jump & gravity
    if (state.isLocked && keys.has('Space') && state.grounded && !state.isInWater) {
      velocityY = 7.4;
      state.grounded = false;
      state.crouching = false;
    }

    velocityY -= 19.6 * dt;
    state.position.y += velocityY * dt;

    const minY = floorY + currentEyeHeight;
    if (state.position.y <= minY) {
      state.position.y = minY;
      velocityY = 0;
      state.grounded = true;
    }

    // Noise level used by wildlife & isolated villagers
    state.speed = moving ? moveSpeed : 0;
    const targetNoise = !moving ? 0.04 : state.crouching ? 0.16 : state.sprinting ? 0.95 : 0.45;
    state.noiseLevel += (targetNoise - state.noiseLevel) * Math.min(1, dt * 6);

    // Organic head-bob & footstep trigger
    let bobY = 0;
    let bobX = 0;
    if (moving && state.grounded) {
      const bobFreq = state.sprinting ? 11.2 : state.crouching ? 5.2 : 7.8;
      headBobPhase += dt * bobFreq;
      const sinVal = Math.sin(headBobPhase);
      const bobAmp = (state.sprinting ? 0.095 : state.crouching ? 0.025 : 0.05) * aimSlowdown;
      bobY = sinVal * bobAmp;
      bobX = Math.cos(headBobPhase * 0.5) * bobAmp * 0.55;

      if (lastFootstepSin >= 0 && sinVal < 0) {
        pendingFootstep = true;
      }
      lastFootstepSin = sinVal;
    } else {
      // Gentle breathing motion while idle
      bobY = Math.sin(elapsed * 1.6) * 0.012 * aimSlowdown;
      lastFootstepSin = 0;
    }

    camera.position.set(state.position.x + bobX, state.position.y + bobY, state.position.z);
    camera.rotation.set(state.pitch, state.yaw, 0);
  };

  return {
    state,
    camera,
    lock,
    unlock,
    damage,
    heal,
    addScore,
    getForwardDirection,
    update,
    consumeFootstep,
  };
}
