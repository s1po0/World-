import './ui/styles.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { WORLD_CONFIG } from './core/config';
import { createRenderPipeline } from './core/renderer';
import { createSkySystem } from './world/sky';
import { createOceanSystem } from './world/ocean';
import { createTimeOfDaySystem } from './world/timeOfDay';
import { createTerrainSystem } from './world/terrain';
import { createFoliageSystem } from './world/foliage';

const canvas = document.getElementById('app-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / Math.max(1, window.innerHeight),
  0.2,
  WORLD_CONFIG.cameraFar,
);

const pipeline = createRenderPipeline(canvas, scene, camera);
const sky = createSkySystem(scene);
const ocean = createOceanSystem(scene);
const terrain = createTerrainSystem(scene);
ocean.setHeightMap(terrain.heightMapTexture, WORLD_CONFIG.worldSize);
const foliage = createFoliageSystem(scene, terrain);
const timeOfDay = createTimeOfDaySystem(scene, sky, ocean);

camera.position.set(terrain.spawnPoint.x + 120, 145, terrain.spawnPoint.z + 180);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 8;
controls.maxDistance = 420;
controls.target.set(0, 10, -40);

// Minimalist atmospheric HUD for Step 1 preview
uiRoot.innerHTML = `
  <div class="hud-badge">
    <div class="hud-title">WORLD</div>
    <div class="hud-subtitle" id="hud-phase">Morning Light</div>
  </div>
  <div class="time-panel">
    <div class="time-panel-row">
      <span>Time of Day</span>
      <span class="time-value" id="hud-clock">08:24</span>
    </div>
    <input class="time-slider" id="time-slider" type="range" min="0" max="24" step="0.05" value="${WORLD_CONFIG.initialTimeOfDay}" />
  </div>
`;

const clockEl = document.getElementById('hud-clock') as HTMLSpanElement;
const phaseEl = document.getElementById('hud-phase') as HTMLDivElement;
const timeSlider = document.getElementById('time-slider') as HTMLInputElement;

timeSlider.addEventListener('input', () => {
  timeOfDay.setHour(parseFloat(timeSlider.value));
});

window.addEventListener('resize', () => {
  pipeline.resize(window.innerWidth, window.innerHeight);
});

const timer = new THREE.Clock();
const shadowCenter = new THREE.Vector3();
let uiSyncTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(timer.getDelta(), 0.05);
  const elapsed = timer.elapsedTime;

  controls.update();

  shadowCenter.set(camera.position.x, 0, camera.position.z);
  sky.update(elapsed, camera.position);
  ocean.update(elapsed);
  foliage.update(elapsed);
  timeOfDay.update(dt, pipeline.renderer, scene, shadowCenter);

  uiSyncTimer += dt;
  if (uiSyncTimer > 0.12) {
    uiSyncTimer = 0;
    clockEl.textContent = timeOfDay.getFormattedTime();
    phaseEl.textContent = timeOfDay.getPhaseName();
    if (document.activeElement !== timeSlider) {
      timeSlider.value = timeOfDay.hour.toFixed(2);
    }
  }

  pipeline.render();
}

animate();
