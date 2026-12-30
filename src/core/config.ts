export const WORLD_CONFIG = {
  /** Total island mesh width/depth in world meters */
  worldSize: 1600,
  /** Approximate playable island radius before deep ocean */
  islandRadius: 680,
  /** Sea surface elevation in world meters */
  waterLevel: 0,
  /** Sky dome radius */
  skyRadius: 2400,
  /** Initial time of day in hours (0..24) — golden morning light */
  initialTimeOfDay: 8.4,
  /** Duration of a full 24h cycle in real seconds */
  dayDurationSeconds: 720,
  /** Far plane for perspective camera */
  cameraFar: 3200,
  /** Base player eye height */
  eyeHeight: 1.75,
  /** Seed for deterministic world generation */
  seed: 42073,
} as const;

export const QUALITY = {
  maxPixelRatio: 2,
  shadowMapSize: 2048,
  bloomStrength: 0.22,
  bloomRadius: 0.45,
  bloomThreshold: 0.92,
} as const;
