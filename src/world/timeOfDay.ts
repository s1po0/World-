import * as THREE from 'three';
import { WORLD_CONFIG } from '../core/config';
import { clamp, smoothstep } from '../core/noise';
import type { SkySystem } from './sky';
import type { OceanSystem } from './ocean';

export interface TimeOfDaySystem {
  hour: number;
  paused: boolean;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fog: THREE.FogExp2;
  sunDirection: THREE.Vector3;
  nightFactor: number;
  setHour: (hour: number) => void;
  update: (dt: number, renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowCenter: THREE.Vector3) => void;
  getFormattedTime: () => string;
  getPhaseName: () => string;
}

const DAY_ZENITH = new THREE.Color(0x16459e);
const GOLDEN_ZENITH = new THREE.Color(0x1c3370);
const NIGHT_ZENITH = new THREE.Color(0x030714);

const DAY_HORIZON = new THREE.Color(0xa9c4d8);
const GOLDEN_HORIZON = new THREE.Color(0xf58238);
const NIGHT_HORIZON = new THREE.Color(0x0a1326);

const SUN_DAY = new THREE.Color(0xfff5e4);
const SUN_GOLDEN = new THREE.Color(0xff8e47);
const MOON_COLOR = new THREE.Color(0x7ca2d6);

export function createTimeOfDaySystem(
  scene: THREE.Scene,
  sky: SkySystem,
  ocean: OceanSystem,
): TimeOfDaySystem {
  let hour: number = WORLD_CONFIG.initialTimeOfDay;
  let paused = false;
  let envBakeCooldown = 0;

  const sunLight = new THREE.DirectionalLight(0xfff2dc, 3.0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  const d = 90;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x9ec4e8, 0x3b4d38, 0.72);
  scene.add(hemiLight);

  const fog = new THREE.FogExp2(0x9ec4e8, 0.00072);
  scene.fog = fog;

  const sunDirection = new THREE.Vector3();
  const shadowRight = new THREE.Vector3();
  const shadowUp = new THREE.Vector3();
  const snapped = new THREE.Vector3();
  const moonDirection = new THREE.Vector3();
  const tmpZenith = new THREE.Color();
  const tmpHorizon = new THREE.Color();
  const tmpSunColor = new THREE.Color();

  let nightFactor = 0;

  const applyLighting = (shadowCenter: THREE.Vector3) => {
    // 6:00 = sunrise (angle 0), 12:00 = zenith (PI/2), 18:00 = sunset (PI)
    const angle = ((hour - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(angle);
    const horiz = Math.cos(angle);

    sunDirection.set(horiz * 0.88, elev, -0.46).normalize();
    moonDirection.copy(sunDirection).negate();

    const dayAmount = smoothstep(-0.16, 0.28, elev);
    const goldenAmount =
      smoothstep(-0.14, 0.05, elev) * (1 - smoothstep(0.08, 0.36, elev));
    nightFactor = 1 - smoothstep(-0.18, 0.06, elev);

    tmpZenith.copy(NIGHT_ZENITH).lerp(DAY_ZENITH, dayAmount);
    tmpZenith.lerp(GOLDEN_ZENITH, goldenAmount * 0.75);

    tmpHorizon.copy(NIGHT_HORIZON).lerp(DAY_HORIZON, dayAmount);
    tmpHorizon.lerp(GOLDEN_HORIZON, goldenAmount * 0.9);

    tmpSunColor.copy(SUN_GOLDEN).lerp(SUN_DAY, smoothstep(-0.02, 0.3, elev));

    // Update sky uniforms
    sky.uniforms.uSunDirection.value.copy(sunDirection);
    sky.uniforms.uMoonDirection.value.copy(moonDirection);
    sky.uniforms.uNightFactor.value = nightFactor;

    // Key directional light swaps gracefully between sun and moonlight
    const isNightLight = elev < -0.06;
    const activeDir = isNightLight ? moonDirection : sunDirection;
    // Snap the shadow frustum to whole texels so edges don't crawl as the player walks
    shadowRight.set(0, 1, 0).cross(activeDir).normalize();
    shadowUp.copy(activeDir).cross(shadowRight).normalize();
    const texel = (d * 2) / sunLight.shadow.mapSize.x;
    const sx = shadowCenter.dot(shadowRight);
    const sy = shadowCenter.dot(shadowUp);
    snapped
      .copy(shadowCenter)
      .addScaledVector(shadowRight, Math.round(sx / texel) * texel - sx)
      .addScaledVector(shadowUp, Math.round(sy / texel) * texel - sy);
    sunLight.position.copy(snapped).addScaledVector(activeDir, 240);
    sunLight.target.position.copy(snapped);
    sunLight.target.updateMatrixWorld();

    if (isNightLight) {
      sunLight.color.copy(MOON_COLOR);
      sunLight.intensity = 0.55 * clamp(-elev * 4, 0.2, 1);
    } else {
      sunLight.color.copy(tmpSunColor);
      sunLight.intensity = 0.8 + dayAmount * 2.9;
    }

    // Hemisphere ambient fill
    hemiLight.color.copy(tmpHorizon);
    hemiLight.groundColor.setRGB(
      0.06 + dayAmount * 0.20,
      0.08 + dayAmount * 0.22,
      0.07 + dayAmount * 0.14,
    );
    hemiLight.intensity = 0.22 + dayAmount * 0.42;

    // Atmosphere fog matches horizon closely for seamless distant blending
    fog.color.copy(tmpHorizon);
    fog.density = 0.00068 + nightFactor * 0.00028 + goldenAmount * 0.00018;

    // Ocean reflects the exact same atmosphere
    ocean.uniforms.uSunDirection.value.copy(sunDirection);
    ocean.uniforms.uSunColor.value.copy(tmpSunColor);
    ocean.uniforms.uSkyZenithColor.value.copy(tmpZenith);
    ocean.uniforms.uSkyHorizonColor.value.copy(tmpHorizon);
    ocean.uniforms.uFogColor.value.copy(fog.color);
    ocean.uniforms.uFogDensity.value = fog.density;
  };

  const setHour = (nextHour: number) => {
    hour = ((nextHour % 24) + 24) % 24;
    envBakeCooldown = 0; // force environment rebake next update
  };

  const getFormattedTime = () => {
    const h = Math.floor(hour);
    const m = Math.floor((hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const getPhaseName = () => {
    if (hour >= 5 && hour < 8) return 'Dawn';
    if (hour >= 8 && hour < 16.5) return 'Day';
    if (hour >= 16.5 && hour < 19.5) return 'Golden Hour';
    if (hour >= 19.5 && hour < 21) return 'Dusk';
    return 'Night';
  };

  const update = (
    dt: number,
    renderer: THREE.WebGLRenderer,
    targetScene: THREE.Scene,
    shadowCenter: THREE.Vector3,
  ) => {
    if (!paused) {
      hour = (hour + (dt / WORLD_CONFIG.dayDurationSeconds) * 24) % 24;
    }

    applyLighting(shadowCenter);

    envBakeCooldown -= dt;
    if (envBakeCooldown <= 0) {
      sky.bakeEnvironment(renderer, targetScene);
      envBakeCooldown = 2.0;
    }
  };

  return {
    get hour() {
      return hour;
    },
    get paused() {
      return paused;
    },
    set paused(v: boolean) {
      paused = v;
    },
    sunLight,
    hemiLight,
    fog,
    sunDirection,
    get nightFactor() {
      return nightFactor;
    },
    setHour,
    update,
    getFormattedTime,
    getPhaseName,
  };
}
