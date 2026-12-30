/**
 * Pure (render-independent) description of the muddy track: its spline, distance
 * queries and where water collects. Shared by terrain dressing, foliage and effects.
 */
import { fbm2D, smoothstep } from '../core/noise';

export const ROAD_WIDTH = 7.2;
export const ROAD_SAMPLE_SPACING = 0.75;

/** From the southern cove up to the north-eastern summit, keeping well away from the village */
const CONTROL: [number, number][] = [
  [-16, 328], [-16, 288], [-16, 248], [-8, 208], [32, 168], [48, 128], [72, 88], [96, 48],
  [120, 8], [160, -32], [176, -72], [176, -112], [208, -120], [248, -152], [272, -192],
  [280, -208], [256, -216],
];

export interface RoadPoint {
  x: number;
  z: number;
  /** Distance along the road from the cove, in meters */
  s: number;
  /** Unit tangent */
  tx: number;
  tz: number;
}

export interface RoadQuery {
  /** Distance to the centre line in meters */
  dist: number;
  /** 0 = left edge, 1 = right edge (outside this range means off the road) */
  u: number;
  index: number;
}

function catmull(a: number, b: number, c: number, d: number, t: number): number {
  return (
    0.5 *
    (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
  );
}

function buildPoints(): RoadPoint[] {
  const dense: [number, number][] = [];
  for (let i = 0; i < CONTROL.length - 1; i++) {
    const p0 = CONTROL[Math.max(0, i - 1)];
    const p1 = CONTROL[i];
    const p2 = CONTROL[i + 1];
    const p3 = CONTROL[Math.min(CONTROL.length - 1, i + 2)];
    for (let k = 0; k < 64; k++) {
      const t = k / 64;
      dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  dense.push(CONTROL[CONTROL.length - 1]);

  // Resample to an even spacing so texture coordinates don't stretch
  const even: [number, number][] = [dense[0]];
  let carry = 0;
  for (let i = 1; i < dense.length; i++) {
    const [ax, az] = dense[i - 1];
    const [bx, bz] = dense[i];
    const len = Math.hypot(bx - ax, bz - az);
    let d = ROAD_SAMPLE_SPACING - carry;
    while (d <= len) {
      even.push([ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len]);
      d += ROAD_SAMPLE_SPACING;
    }
    carry = len - (d - ROAD_SAMPLE_SPACING);
  }

  return even.map(([x, z], i) => {
    const prev = even[Math.max(0, i - 1)];
    const next = even[Math.min(even.length - 1, i + 1)];
    const len = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1;
    return {
      x,
      z,
      s: i * ROAD_SAMPLE_SPACING,
      tx: (next[0] - prev[0]) / len,
      tz: (next[1] - prev[1]) / len,
    };
  });
}

export const ROAD_POINTS: RoadPoint[] = buildPoints();

const CELL = 16;
const grid = new Map<string, number[]>();
ROAD_POINTS.forEach((p, i) => {
  const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  const list = grid.get(key);
  if (list) list.push(i);
  else grid.set(key, [i]);
});

/** Nearest road point within one grid cell (at least 16 m), or null when far away */
export function queryRoad(x: number, z: number): RoadQuery | null {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  let best = -1;
  let bestSq = Infinity;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (const i of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
        const p = ROAD_POINTS[i];
        const sq = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (sq < bestSq) {
          bestSq = sq;
          best = i;
        }
      }
    }
  }
  if (best < 0) return null;
  const p = ROAD_POINTS[best];
  // Right-hand vector of the tangent is (-tz, tx)
  const lateral = (x - p.x) * -p.tz + (z - p.z) * p.tx;
  return { dist: Math.sqrt(bestSq), u: lateral / ROAD_WIDTH + 0.5, index: best };
}

/** Wheel-rut profile across the road: 1 in the middle of a rut, 0 elsewhere */
export function rutShape(u: number): number {
  return Math.exp(-(((u - 0.29) / 0.075) ** 2)) + Math.exp(-(((u - 0.71) / 0.075) ** 2));
}

/** 0 = dry mud, 1 = standing water. Water favours the ruts. */
export function puddleAmount(x: number, z: number, u: number): number {
  const n = fbm2D(x * 0.17, z * 0.17, 3, 2.1, 0.5, 4111);
  return smoothstep(0.14, 0.3, n + rutShape(u) * 0.22 - smoothstep(0.34, 0.5, Math.abs(u - 0.5)));
}
