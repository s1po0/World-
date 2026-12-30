/**
 * Planar reflection for the road puddles: the scene is rendered a second time
 * from a camera mirrored through a horizontal plane at the nearby road height.
 */
import * as THREE from 'three';
import { ROAD_POINTS } from '../world/roadPath';
import type { TerrainSystem } from '../world/terrain';

/** Puddles only get a mirror pass when the track is this close */
const RANGE = 60;
const CLIP_BIAS = 0.003;

export interface ReflectionUniforms {
  uReflection: { value: THREE.Texture | null };
  uReflectionMatrix: { value: THREE.Matrix4 };
  uPlaneY: { value: number };
  uReflectionOn: { value: number };
}

export interface PuddleReflection {
  render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;
}

export function createPuddleReflection(
  renderer: THREE.WebGLRenderer,
  terrain: TerrainSystem,
  road: THREE.Mesh,
  uniforms: ReflectionUniforms,
): PuddleReflection {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  uniforms.uReflection.value = target.texture;

  const mirror = new THREE.PerspectiveCamera();
  const size = new THREE.Vector2();
  const planePoint = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const eye = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const viewMeshes: THREE.Object3D[] = [];

  /** Road height a few meters ahead of the viewer, or null when away from the track */
  const findPlaneHeight = (): number | null => {
    const ax = eye.x + forward.x * 8;
    const az = eye.z + forward.z * 8;
    let best = RANGE * RANGE;
    let found = -1;
    for (let i = 0; i < ROAD_POINTS.length; i += 2) {
      const p = ROAD_POINTS[i];
      const sq = (p.x - ax) ** 2 + (p.z - az) ** 2;
      if (sq < best) {
        best = sq;
        found = i;
      }
    }
    if (found < 0) return null;
    const p = ROAD_POINTS[found];
    return terrain.getSurfaceHeight(p.x, p.z) + 0.1;
  };

  const render = (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => {
    camera.updateMatrixWorld();
    eye.setFromMatrixPosition(camera.matrixWorld);
    forward.set(0, 0, -1).transformDirection(camera.matrixWorld);

    const height = findPlaneHeight();
    if (height === null || eye.y <= height + 0.1) {
      uniforms.uReflectionOn.value = 0;
      return;
    }

    renderer.getDrawingBufferSize(size);
    const w = Math.max(1, Math.floor(size.x / 2));
    const h = Math.max(1, Math.floor(size.y / 2));
    if (target.width !== w || target.height !== h) target.setSize(w, h);

    // Mirror position, view direction and up vector through the plane
    planePoint.set(eye.x, height, eye.z);
    mirror.position.set(eye.x, 2 * height - eye.y, eye.z);
    lookAt.copy(forward);
    lookAt.y = -lookAt.y;
    lookAt.add(mirror.position);
    mirror.up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    mirror.up.y = -mirror.up.y;
    mirror.lookAt(lookAt);
    mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);

    uniforms.uReflectionMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirror.projectionMatrix)
      .multiply(mirror.matrixWorldInverse);
    uniforms.uPlaneY.value = height;

    // Oblique near plane, so nothing below the water leaks into the mirror
    plane.setFromNormalAndCoplanarPoint(up, planePoint).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = mirror.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + e[8]) / e[0];
    q.y = (Math.sign(clip.y) + e[9]) / e[5];
    q.z = -1;
    q.w = (1 + e[10]) / e[14];
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1 - CLIP_BIAS;
    e[14] = clip.w;

    // Hide the first-person rifle's meshes (not its muzzle light: changing the
    // light count between passes would force shader rebuilds)
    viewMeshes.length = 0;
    camera.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.visible) viewMeshes.push(o);
    });
    for (const m of viewMeshes) m.visible = false;
    road.visible = false;

    const previousTarget = renderer.getRenderTarget();
    const autoShadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, mirror);
    renderer.setRenderTarget(previousTarget);
    renderer.shadowMap.autoUpdate = autoShadows;

    road.visible = true;
    for (const m of viewMeshes) m.visible = true;
    uniforms.uReflectionOn.value = 1;
  };

  return { render };
}
