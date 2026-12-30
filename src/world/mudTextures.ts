/**
 * Seamlessly tiling procedural mud. One height field drives every map so that
 * colour and surface detail always agree with each other.
 */
import * as THREE from 'three';
import { clamp, createRng, smoothstep } from '../core/noise';
import { rutShape } from './roadPath';

const SIZE = 512;
/** Road length covered by one texture repeat, in meters */
export const MUD_TILE_LENGTH = 8;

const lattice = (() => {
  const rng = createRng(90210);
  return Float32Array.from({ length: 256 * 256 }, () => rng());
})();

/** Value noise that wraps every `px` x `py` lattice cells */
function tileNoise(x: number, y: number, px: number, py: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % px) + px) % px;
  const y0 = ((iy % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = lattice[y0 * 256 + x0];
  const b = lattice[y0 * 256 + x1];
  const c = lattice[y1 * 256 + x0];
  const d = lattice[y1 * 256 + x1];
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function tileFbm(u: number, v: number, base: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = base;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u * freq + i * 17, v * freq + i * 31, freq, freq);
    norm += amp;
    freq *= 2;
    amp *= 0.55;
  }
  return sum / norm;
}

/** Scattered rounded stones: at most one per wrapping cell, each with its own size */
function pebbleAt(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let out = 0;
  for (let cy = iy - 1; cy <= iy + 1; cy++) {
    for (let cx = ix - 1; cx <= ix + 1; cx++) {
      const k = (((cy % 36) + 36) % 36) * 256 + (((cx % 36) + 36) % 36);
      if (lattice[k + 40] > 0.42) continue;
      const radius = 0.1 + lattice[k + 80] ** 2 * 0.32;
      const d = Math.hypot(x - cx - lattice[k + 120], (y - cy - lattice[k + 160]) * 1.25);
      out = Math.max(out, smoothstep(radius, radius * 0.45, d));
    }
  }
  return out;
}

interface MudField {
  height: Float32Array;
  pebble: Float32Array;
}

function buildField(): MudField {
  const height = new Float32Array(SIZE * SIZE);
  const pebble = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      // Warp the lookup so ruts wander and clods look churned
      const warp = (tileFbm(u, v, 4, 3) - 0.5) * 0.07;
      const rut = rutShape(u + warp);
      const lumps = tileFbm(u + warp, v, 8, 5);
      const grain = tileFbm(u, v, 64, 2);
      const stone = pebbleAt(u * 36 + warp * 3, v * 36);
      // Chevron-like churn inside the ruts
      const tread = Math.sin((v * 26 + Math.abs(u - 0.5) * 9) * Math.PI * 2) * 0.5 + 0.5;
      const i = y * SIZE + x;
      pebble[i] = stone * (1 - clamp(rut, 0, 1));
      height[i] =
        lumps * 0.7 + grain * 0.1 + pebble[i] * 0.16 - rut * 0.34 + rut * smoothstep(0.55, 0.9, tread) * 0.09;
    }
  }
  return { height, pebble };
}

function toTexture(pixels: Uint8ClampedArray<ArrayBuffer>, srgb: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, SIZE, SIZE), 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  // Keep row 0 at v = 0 so normal-map slopes have the right sign
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tangent-space normals from the height field, wrapping at both seams */
function normalsFrom(height: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  const strength = 9;
  for (let y = 0; y < SIZE; y++) {
    const up = ((y + 1) % SIZE) * SIZE;
    const down = ((y - 1 + SIZE) % SIZE) * SIZE;
    for (let x = 0; x < SIZE; x++) {
      const nx = (height[y * SIZE + ((x - 1 + SIZE) % SIZE)] - height[y * SIZE + ((x + 1) % SIZE)]) * strength;
      const ny = (height[down + x] - height[up + x]) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * SIZE + x) * 4;
      out[i] = ((nx / len) * 0.5 + 0.5) * 255;
      out[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      out[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

export interface MudTextures {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createMudTextures(): MudTextures {
  const { height, pebble } = buildField();
  const albedo = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const h = height[i];
      const patch = tileFbm(x / SIZE, y / SIZE, 3, 3);
      // Low ground is dark and damp, crests are paler dry clay
      const t = smoothstep(0.02, 0.62, h) * 0.75 + patch * 0.25;
      let r = 48 + t * 92;
      let g = 33 + t * 66;
      let b = 22 + t * 42;
      const p = pebble[i];
      r += (132 - r) * p * 0.55;
      g += (121 - g) * p * 0.55;
      b += (106 - b) * p * 0.55;
      albedo[i * 4] = r;
      albedo[i * 4 + 1] = g;
      albedo[i * 4 + 2] = b;
      albedo[i * 4 + 3] = 255;
    }
  }
  // Damp hollows are glossy, dry crests and stones stay matte (three.js reads green)
  const rough = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const dry = clamp(smoothstep(0.04, 0.45, height[i]) + pebble[i], 0, 1);
    const value = (0.34 + dry * 0.62) * 255;
    rough.set([value, value, value, 255], i * 4);
  }
  return {
    map: toTexture(albedo, true),
    normalMap: toTexture(normalsFrom(height), false),
    roughnessMap: toTexture(rough, false),
  };
}
