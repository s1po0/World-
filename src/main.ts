import './ui/styles.css';
import * as THREE from 'three';
import { WORLD_CONFIG } from './core/config';
import { createRenderPipeline } from './core/renderer';
import { createSkySystem } from './world/sky';
import { createOceanSystem } from './world/ocean';
import { createTimeOfDaySystem } from './world/timeOfDay';
import { createTerrainSystem } from './world/terrain';
import { createFoliageSystem } from './world/foliage';
import { createRoadSystem } from './world/road';
import { createPuddleReflection } from './fx/puddleReflection';
import { createSplashSystem } from './fx/splashes';
import { createContactShadows, type GroundSpot } from './fx/contactShadows';
import { createVillageSystem } from './world/village';
import { createPlayerController } from './game/player';
import { createSniperSystem } from './game/sniper';
import { createWildlifeSystem } from './game/wildlife';
import { createAudioSystem } from './game/audio';
import { createCampfireSystem } from './game/campfire';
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
const road = createRoadSystem(scene, terrain);
const timeOfDay = createTimeOfDaySystem(scene, sky, ocean);

const hud = createHudSystem(uiRoot);
const audio = createAudioSystem();
const player = createPlayerController(camera, canvas, terrain);
const sniper = createSniperSystem(scene, camera, terrain);
const wildlife = createWildlifeSystem(scene, terrain);
const village = createVillageSystem(scene, terrain);
const campfires = createCampfireSystem(scene, terrain);

const contactShadows = createContactShadows(scene, terrain, foliage.groundSpots);
const footprints: GroundSpot[] = [];

const reflection = createPuddleReflection(
  pipeline.renderer,
  terrain,
  road.mesh,
  road.reflectionUniforms,
);

const splashes = createSplashSystem(scene, terrain);
const drawingSize = new THREE.Vector2();

sniper.registerTargetsProvider(() => wildlife.getHitTargets());
sniper.onShotFired = (origin) => {
  audio.playGunshot();
  wildlife.alertGunshot(origin);
  village.alertGunshot(origin);
};
sniper.onBulletHit = (ev) => {
  audio.playHit(ev.isHeadshot);
  hud.showHitMarker(ev.isHeadshot);
};

sniper.onGroundImpact = (at) => splashes.splash(at.x, at.z, 1.4);

let nightVision = false;
const forwardTmp = new THREE.Vector3();

window.addEventListener('keydown', (e) => {
  if (!player.state.isLocked) return;
  if (e.code === 'KeyN') {
    nightVision = !nightVision;
    hud.showToast(nightVision ? 'NIGHT VISION ON' : 'NIGHT VISION OFF', 1400);
  } else if (e.code === 'KeyF') {
    player.getForwardDirection(forwardTmp);
    forwardTmp.y = 0;
    forwardTmp.normalize();
    const ok = campfires.placeCampfire(player.state.position, forwardTmp);
    hud.showToast(ok ? 'Campfire lit — warmth restores HP' : 'Cannot build campfire in water', 2200);
  }
});

hud.onStartClick(() => {
  audio.unlock();
  player.lock();
});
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

  const aimSlowdown = sniper.scoped || sniper.binoculars ? 0.42 : 1;
  player.update(dt, elapsed, aimSlowdown);
  if (player.consumeFootstep()) {
    audio.playFootstep(player.state.isInWater, player.state.sprinting);
    // Thrown slightly ahead of the boot so it shows in first person
    player.getForwardDirection(forwardTmp);
    const { position, sprinting, crouching } = player.state;
    splashes.splash(
      position.x + forwardTmp.x * 1.3,
      position.z + forwardTmp.z * 1.3,
      sprinting ? 1.25 : crouching ? 0.35 : 0.7,
      forwardTmp.x,
      forwardTmp.z,
    );
  }

  sniper.update(dt, elapsed, player.state.isLocked);
  wildlife.update(
    dt,
    elapsed,
    player.state.position,
    player.state.noiseLevel,
    timeOfDay.nightFactor > 0.45,
    (dmg) => {
      player.damage(dmg);
      hud.showToast('A wolf struck you!', 1600);
    },
    (species, isHeadshot, pts, dist) => {
      player.addScore(pts, true);
      const label = species.toUpperCase();
      hud.showToast(
        isHeadshot
          ? `CRITICAL ${label} · ${Math.round(dist)}m (+${pts})`
          : `${label} DOWN · ${Math.round(dist)}m (+${pts})`,
        3200,
      );
    },
  );

  village.update(
    dt,
    elapsed,
    player.state.position,
    player.state.noiseLevel,
    timeOfDay.nightFactor > 0.45,
    () => {
      audio.playDiscoveryChime();
      player.addScore(500);
      hud.showToast(
        'DISCOVERED: Hidden Valley Village — An isolated tribe untouched by the outside world (+500)',
        5400,
      );
    },
    (msg) => hud.showToast(msg, 3200),
  );

  footprints.length = 0;
  wildlife.getFootprints(footprints);
  village.getFootprints(footprints);
  contactShadows.update(footprints);

  for (const f of footprints) {
    // Running animals splash about five times a second, walkers less often
    if (f.speed && Math.random() < dt * f.speed * 0.6) splashes.splash(f.x, f.z, 0.8);
  }
  pipeline.renderer.getDrawingBufferSize(drawingSize);
  splashes.update(dt, drawingSize.y, 1 - timeOfDay.nightFactor * 0.82);

  campfires.update(dt, elapsed, player.state.position, (amt) => player.heal(amt));

  // Subtle exposure lift when Night Vision is engaged
  pipeline.renderer.toneMappingExposure = nightVision ? 1.85 : 1.08;

  shadowCenter.set(player.state.position.x, 0, player.state.position.z);
  sky.update(elapsed, camera.position);
  ocean.update(elapsed);
  foliage.update(elapsed);
  timeOfDay.update(dt, pipeline.renderer, scene, shadowCenter);
  audio.updateAmbience(player.state.position.y, sniper.windSpeed, timeOfDay.nightFactor > 0.45);

  uiTimer += dt;
  if (uiTimer >= 0.05) {
    uiTimer = 0;
    hud.update({
      biome: terrain.getBiome(player.state.position.x, player.state.position.z),
      timeText: timeOfDay.getFormattedTime(),
      phase: timeOfDay.getPhaseName(),
      yaw: player.state.yaw,
      windAngle: Math.atan2(sniper.windDirection.y, sniper.windDirection.x),
      windSpeed: sniper.windSpeed,
      health: player.state.health,
      maxHealth: player.state.maxHealth,
      stamina: player.state.stamina,
      maxStamina: player.state.maxStamina,
      ammo: sniper.ammo,
      maxAmmo: sniper.maxAmmo,
      reloading: sniper.reloading,
      score: player.state.score,
      kills: player.state.kills,
      rangeMeters: sniper.rangeMeters,
      scoped: sniper.scoped,
      binoculars: sniper.binoculars,
      holdingBreath: sniper.holdingBreath,
      nightVision,
      stealth: player.state.crouching,
      alertLevel: village.alertLevel,
      villageDiscovered: village.discovered,
      statusMessage: null,
      isLocked: player.state.isLocked,
    });
  }

  reflection.render(scene, camera);
  pipeline.cinematic.setSun(timeOfDay.sunDirection, timeOfDay.sunLight.color);
  pipeline.cinematic.setMotion(dt, player.state.sprinting, sniper.scoped || sniper.binoculars);
  pipeline.render();
}

animate();
