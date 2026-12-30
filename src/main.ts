import './ui/styles.css';
import * as THREE from 'three';
import { WORLD_CONFIG } from './core/config';
import { createRenderPipeline } from './core/renderer';
import { createSkySystem } from './world/sky';
import { createOceanSystem } from './world/ocean';
import { createTimeOfDaySystem } from './world/timeOfDay';
import { createTerrainSystem } from './world/terrain';
import { createFoliageSystem } from './world/foliage';
import { createPlayerController } from './game/player';
import { createHudSystem } from './ui/hud';

const canvas = document.getElementById('app-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  62,
  window.innerWidth / Math.max(1, window.innerHeight),
  0.12,
  WORLD_CONFIG.cameraFar,
);
scene.add(camera);

const pipeline = createRenderPipeline(canvas, scene, camera);
const sky = createSkySystem(scene);
const ocean = createOceanSystem(scene);
const terrain = createTerrainSystem(scene);
ocean.setHeightMap(terrain.heightMapTexture, WORLD_CONFIG.worldSize);
const foliage = createFoliageSystem(scene, terrain);
const timeOfDay = createTimeOfDaySystem(scene, sky, ocean);

const hud = createHudSystem(uiRoot);
const player = createPlayerController(camera, canvas, terrain);

hud.onStartClick(() => player.lock());
hud.onTimeSlider((h) => timeOfDay.setHour(h));

window.addEventListener('resize', () => {
  pipeline.resize(window.innerWidth, window.innerHeight);
});

const timer = new THREE.Clock();
const shadowCenter = new THREE.Vector3();
let uiTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(timer.getDelta(), 0.05);
  const elapsed = timer.elapsedTime;

  player.update(dt, elapsed);

  shadowCenter.set(player.state.position.x, 0, player.state.position.z);
  sky.update(elapsed, camera.position);
  ocean.update(elapsed);
  foliage.update(elapsed);
  timeOfDay.update(dt, pipeline.renderer, scene, shadowCenter);

  uiTimer += dt;
  if (uiTimer >= 0.05) {
    uiTimer = 0;
    hud.update({
      biome: terrain.getBiome(player.state.position.x, player.state.position.z),
      timeText: timeOfDay.getFormattedTime(),
      phase: timeOfDay.getPhaseName(),
      yaw: player.state.yaw,
      windAngle: 0.4,
      windSpeed: 2.4,
      health: player.state.health,
      maxHealth: player.state.maxHealth,
      stamina: player.state.stamina,
      maxStamina: player.state.maxStamina,
      ammo: 5,
      maxAmmo: 5,
      reloading: false,
      score: player.state.score,
      kills: player.state.kills,
      rangeMeters: null,
      scoped: false,
      binoculars: false,
      holdingBreath: false,
      nightVision: false,
      stealth: player.state.crouching,
      alertLevel: 0,
      villageDiscovered: false,
      statusMessage: null,
      isLocked: player.state.isLocked,
    });
  }

  pipeline.render();
}

animate();
