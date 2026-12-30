import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { CinematicPass } from '../fx/cinematicPass';
import { COLOR_GRADE_SHADER } from '../fx/colorGrade';
import { QUALITY } from './config';

export interface RenderPipeline {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  cinematic: CinematicPass;
  resize: (width: number, height: number) => void;
  render: () => void;
}

/**
 * Configures a high-dynamic-range WebGL2 renderer with ACES Filmic tone mapping,
 * soft PCF shadows, and subtle post-processing bloom for realistic sunlight glints,
 * campfires, and muzzle flashes.
 */
export function createRenderPipeline(
  canvas: HTMLCanvasElement,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): RenderPipeline {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    stencil: false,
  });

  const pixelRatio = Math.min(window.devicePixelRatio || 1, QUALITY.maxPixelRatio);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, window.innerWidth * pixelRatio),
    Math.max(1, window.innerHeight * pixelRatio),
    {
      // Anti-aliasing happens in the cinematic pass's own target
      type: THREE.HalfFloatType,
    },
  );

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);

  const cinematic = new CinematicPass(scene, camera);
  composer.addPass(cinematic);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    QUALITY.bloomStrength,
    QUALITY.bloomRadius,
    QUALITY.bloomThreshold,
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const grade = new ShaderPass(COLOR_GRADE_SHADER);
  composer.addPass(grade);

  const resize = (width: number, height: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, QUALITY.maxPixelRatio);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    bloomPass.resolution.set(width, height);
  };

  return {
    renderer,
    composer,
    bloomPass,
    cinematic,
    resize,
    render: () => {
      grade.uniforms.uTime.value = performance.now() / 1000;
      composer.render();
    },
  };
}
