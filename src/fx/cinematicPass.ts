/**
 * Renders the scene into its own target (keeping depth) and composites
 * screen-space effects that need that depth.
 */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 uSunUv;
  uniform vec3 uSunColor;
  uniform float uSunStrength;
  uniform float uAspect;
  uniform mat4 uInvViewProj;
  uniform mat4 uPrevViewProj;
  uniform float uShutter;
  uniform float uRush;
  uniform float uNear;
  uniform float uFar;
  varying vec2 vUv;

  const int RAY_STEPS = 48;

  // March toward the sun, gathering light wherever the sky is visible. Trees and
  // ridges block samples, which carves the glow into separate beams.
  vec3 sunBeams() {
    vec2 delta = (uSunUv - vUv) * (0.92 / float(RAY_STEPS));
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 p = vUv + delta * jitter;
    float decay = 1.0;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < RAY_STEPS; i++) {
      if (p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0) {
        float sky = step(0.999999, texture2D(tDepth, p).r);
        vec2 d = (p - uSunUv) * vec2(uAspect, 1.0);
        sum += min(texture2D(tColor, p).rgb, vec3(5.0)) * sky * exp(-dot(d, d) * 11.0) * decay;
      }
      decay *= 0.975;
      p += delta;
    }
    return sum / float(RAY_STEPS);
  }

  const int BLUR_STEPS = 10;
  // Anything closer than this is the first-person rifle, which moves with the camera
  const float VIEWMODEL_RANGE = 1.8;

  float viewDistance(float depth) {
    return uNear * uFar / (uFar - depth * (uFar - uNear));
  }

  // Where this pixel was last frame, plus a tunnel stretch while sprinting
  vec2 screenVelocity(float depth) {
    vec4 world = uInvViewProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    world /= world.w;
    vec4 prev = uPrevViewProj * world;
    vec2 velocity = vec2(0.0);
    if (prev.w > 0.0) velocity = (vUv - (prev.xy / prev.w * 0.5 + 0.5)) * uShutter;
    vec2 fromCentre = vUv - 0.5;
    velocity += fromCentre * dot(fromCentre, fromCentre) * uRush;
    float len = length(velocity);
    return len > 0.04 ? velocity * (0.04 / len) : velocity;
  }

  vec3 motionBlurred() {
    vec3 centre = texture2D(tColor, vUv).rgb;
    float depth = texture2D(tDepth, vUv).r;
    if (viewDistance(depth) < VIEWMODEL_RANGE) return centre;
    vec2 velocity = screenVelocity(depth);
    if (dot(velocity, velocity) < 1e-7) return centre;

    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.00583715, 0.06711056))));
    vec3 sum = centre;
    float weight = 1.0;
    for (int i = 0; i < BLUR_STEPS; i++) {
      vec2 p = clamp(vUv + velocity * ((float(i) + jitter) / float(BLUR_STEPS) - 0.5), 0.0, 1.0);
      // Never smear the rifle into the background
      if (viewDistance(texture2D(tDepth, p).r) < VIEWMODEL_RANGE) continue;
      sum += texture2D(tColor, p).rgb;
      weight += 1.0;
    }
    return sum / weight;
  }

  void main() {
    vec3 color = motionBlurred();
    if (uSunStrength > 0.001) color += sunBeams() * uSunColor * uSunStrength;
    gl_FragColor = vec4(color, 1.0);
  }
`;

export class CinematicPass extends Pass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly sunDirection = new THREE.Vector3(0, 1, 0);
  private readonly sunPoint = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly viewProj = new THREE.Matrix4();
  private readonly lastViewProj = new THREE.Matrix4();
  private hasHistory = false;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.target.depthTexture = new THREE.DepthTexture(1, 1);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
        uSunColor: { value: new THREE.Color(1, 1, 1) },
        uSunStrength: { value: 0 },
        uAspect: { value: 1 },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uShutter: { value: 0 },
        uRush: { value: 0 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSun(direction: THREE.Vector3, color: THREE.Color): void {
    this.sunDirection.copy(direction);
    this.material.uniforms.uSunColor.value.copy(color);
  }

  /**
   * @param dt frame time, used to keep blur length the same at any frame rate
   * @param aiming scoped or binoculars: keep the picture sharp
   */
  setMotion(dt: number, sprinting: boolean, aiming: boolean): void {
    const u = this.material.uniforms;
    u.uShutter.value = aiming ? 0 : Math.min(2, 0.8 / 60 / Math.max(dt, 1e-3));
    const rush = sprinting && !aiming ? 0.11 : 0;
    u.uRush.value += (rush - u.uRush.value) * Math.min(1, dt * 5);
  }

  private updateHistory(): void {
    const u = this.material.uniforms;
    this.viewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    u.uInvViewProj.value.copy(this.viewProj).invert();
    u.uPrevViewProj.value.copy(this.hasHistory ? this.lastViewProj : this.viewProj);
    this.lastViewProj.copy(this.viewProj);
    this.hasHistory = true;
  }

  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    this.material.uniforms.uAspect.value = width / Math.max(1, height);
  }

  private updateSun(): void {
    const u = this.material.uniforms;
    this.camera.getWorldDirection(this.forward);
    const facing = THREE.MathUtils.smoothstep(this.forward.dot(this.sunDirection), 0.2, 0.75);
    const risen = THREE.MathUtils.smoothstep(this.sunDirection.y, -0.03, 0.12);
    u.uSunStrength.value = facing * risen * 0.85;
    if (facing <= 0) return;
    this.sunPoint.copy(this.camera.position).addScaledVector(this.sunDirection, 1000).project(this.camera);
    u.uSunUv.value.set(this.sunPoint.x * 0.5 + 0.5, this.sunPoint.y * 0.5 + 0.5);
  }

  render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);

    this.updateSun();
    this.updateHistory();
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this.quad.render(renderer);
  }
}
