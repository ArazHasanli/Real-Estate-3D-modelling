import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Building } from '../types';

export interface SceneContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /**
   * Requests a redraw. The scene is drawn only when something changes (battery on phones):
   * camera moves are detected automatically, anything else must call this.
   * Pass `shadows = true` when objects were added, removed, shown or hidden, or lights moved.
   */
  invalidate(shadows?: boolean): void;
  /** Animates to night (true) or day (false). */
  setNight(night: boolean): void;
  readonly night: boolean;
  /** Called with 0 (day) .. 1 (night) on every step of a day/night change. */
  onNightProgress: ((k: number) => void) | null;
  /** Phone / tablet: lower resolution and shadow quality. */
  readonly lowPower: boolean;
  /** Used by the render loop: true if a frame should be drawn now (consumes one request). */
  consumeFrame(): boolean;
  /**
   * Concentrates the shadow map on a small area (e.g. one apartment) for sharp shadows,
   * or with null goes back to covering the whole neighbourhood.
   */
  focusShadows(focus: THREE.Vector3 | null, reach?: number): void;
}

/** Axis-aligned bounds of the footprint polygon on the x/z plane. */
export function footprintBounds(building: Building): { min: THREE.Vector2; max: THREE.Vector2 } {
  const min = new THREE.Vector2(Infinity, Infinity);
  const max = new THREE.Vector2(-Infinity, -Infinity);
  for (const [x, z] of building.footprint) {
    min.set(Math.min(min.x, x), Math.min(min.y, z));
    max.set(Math.max(max.x, x), Math.max(max.y, z));
  }
  return { min, max };
}

/** Opaque meshes cast and receive shadows; see-through ones (glass, markers) do neither. */
export function enableShadows(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const opaque = mats.every((m: THREE.Material) => !m.transparent && m.visible);
    o.castShadow = opaque;
    o.receiveShadow = opaque;
  });
}

/** Day and night presets; everything in between is interpolated. */
const DAY = {
  skyTop: new THREE.Color(0x5d9ad6),
  horizon: new THREE.Color(0xdce7ef),
  sun: new THREE.Color(0xfff1db),
  sunIntensity: 2.4,
  hemiSky: new THREE.Color(0xe4efff),
  hemiGround: new THREE.Color(0xa59c8f),
  hemiIntensity: 1.1,
};
const NIGHT = {
  skyTop: new THREE.Color(0x070d1c),
  horizon: new THREE.Color(0x1d2a45),
  sun: new THREE.Color(0x9fb4ff),
  sunIntensity: 0.5,
  hemiSky: new THREE.Color(0x4a5c88),
  hemiGround: new THREE.Color(0x2a2a33),
  hemiIntensity: 0.6,
};
const NIGHT_TRANSITION_MS = 700;

function makeSky(radius: number): { mesh: THREE.Mesh; top: THREE.Color; horizon: THREE.Color } {
  const top = DAY.skyTop.clone();
  const horizon = DAY.horizon.clone();
  const material = new THREE.ShaderMaterial({
    uniforms: { top: { value: top }, horizon: { value: horizon } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        gl_FragColor = vec4(mix(horizon, top, pow(h, 0.55)), 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material);
  mesh.name = 'sky';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return { mesh, top, horizon };
}

export function createScene(canvas: HTMLCanvasElement, building: Building): SceneContext {
  const lowPower = window.matchMedia('(pointer: coarse)').matches;
  const dpr = window.devicePixelRatio || 1;

  // MSAA is wasted on dense phone screens; the high pixel ratio already smooths edges.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 2, powerPreference: 'high-performance' });
  // Cap pixel ratio: phones report 3x, which costs a lot of fill rate for little gain.
  renderer.setPixelRatio(Math.min(dpr, lowPower ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = lowPower ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  // The scene is static: shadows are re-rendered only when invalidate(true) says so.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();

  const { min, max } = footprintBounds(building);
  const center = new THREE.Vector3((min.x + max.x) / 2, 0, (min.y + max.y) / 2);
  const height = building.floors * building.floorHeight;
  const radius = Math.max(max.x - min.x, max.y - min.y, height);

  // On a portrait phone the horizontal view is narrow: step back so the building fits.
  // Fog and ground scale with it, so the building does not end up inside the fog.
  const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1) || 1;
  const fit = THREE.MathUtils.clamp(0.75 / aspect, 1, 1.8);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, radius * 20 * fit);
  camera.position.set(center.x + radius * 1.4 * fit, height * 1.2 * fit, center.z + radius * 1.6 * fit);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(center.x, height / 2, center.z);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.05; // stay above the ground
  controls.minDistance = radius * 0.5;
  controls.maxDistance = radius * 4 * fit;
  controls.update();

  // Sky dome + fog in the horizon colour: hides the edge of the ground disc.
  // The dome follows the camera (see onBeforeRender), so it never reaches the far plane.
  const sky = makeSky(camera.far * 0.8);
  sky.mesh.onBeforeRender = (_r, _s, cam) => {
    sky.mesh.position.copy(cam.position);
    sky.mesh.updateMatrixWorld();
  };
  scene.add(sky.mesh);
  scene.background = sky.horizon; // fallback colour; shares the animated Color object
  scene.fog = new THREE.Fog(sky.horizon.clone(), radius * 3 * fit, radius * 6 * fit);

  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity);
  scene.add(hemi);

  // Sun with shadows. The shadow box covers the building and its neighbourhood.
  const shadowReach = radius * 3;
  const sunDir = new THREE.Vector3(0.6, 1.0, 0.45).normalize();
  const sun = new THREE.DirectionalLight(DAY.sun, DAY.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(lowPower ? 1024 : 2048);
  const sc = sun.shadow.camera;
  const aimShadows = (focus: THREE.Vector3, reach: number): void => {
    sun.target.position.copy(focus);
    sun.target.updateMatrixWorld();
    // Far enough up the sun direction that the whole building height is inside the box.
    const back = Math.max(reach, height) * 1.5;
    sun.position.copy(focus).addScaledVector(sunDir, back);
    sc.left = -reach;
    sc.right = reach;
    sc.top = reach;
    sc.bottom = -reach;
    sc.near = 0.5;
    sc.far = back + reach * 2;
    sc.updateProjectionMatrix();
  };
  aimShadows(center, shadowReach);
  // A smaller shadow map has bigger texels and needs more bias against stripes ("acne").
  sun.shadow.bias = lowPower ? -0.001 : -0.0004;
  sun.shadow.normalBias = lowPower ? 0.08 : 0.03;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 6 * fit, 48),
    new THREE.MeshStandardMaterial({ color: 0x9fb08a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(center.x, 0, center.z);
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  // --- redraw bookkeeping -------------------------------------------------
  let framesToDraw = 2;
  let shadowsDirty = true;
  const invalidate = (shadows = false): void => {
    framesToDraw = Math.max(framesToDraw, 2);
    if (shadows) shadowsDirty = true;
  };

  // --- day / night ----------------------------------------------------------
  let nightK = 0;
  let night = false;
  let anim: number | null = null;
  const applyNight = (k: number): void => {
    sky.top.lerpColors(DAY.skyTop, NIGHT.skyTop, k);
    sky.horizon.lerpColors(DAY.horizon, NIGHT.horizon, k);
    (scene.fog as THREE.Fog).color.copy(sky.horizon);
    sun.color.lerpColors(DAY.sun, NIGHT.sun, k);
    sun.intensity = THREE.MathUtils.lerp(DAY.sunIntensity, NIGHT.sunIntensity, k);
    hemi.color.lerpColors(DAY.hemiSky, NIGHT.hemiSky, k);
    hemi.groundColor.lerpColors(DAY.hemiGround, NIGHT.hemiGround, k);
    hemi.intensity = THREE.MathUtils.lerp(DAY.hemiIntensity, NIGHT.hemiIntensity, k);
    ctx.onNightProgress?.(k);
    invalidate();
  };

  const ctx: SceneContext = {
    renderer,
    scene,
    camera,
    controls,
    invalidate,
    lowPower,
    onNightProgress: null,
    focusShadows(focus, reach = radius) {
      if (focus) aimShadows(focus, reach);
      else aimShadows(center, shadowReach);
      invalidate(true);
    },
    consumeFrame() {
      if (framesToDraw <= 0) return false;
      framesToDraw--;
      if (shadowsDirty) {
        renderer.shadowMap.needsUpdate = true;
        shadowsDirty = false;
      }
      return true;
    },
    get night() {
      return night;
    },
    setNight(value) {
      night = value;
      const from = nightK;
      const to = value ? 1 : 0;
      const start = performance.now();
      if (anim !== null) cancelAnimationFrame(anim);
      const step = (): void => {
        const t = Math.min((performance.now() - start) / NIGHT_TRANSITION_MS, 1);
        nightK = from + (to - from) * t;
        applyNight(nightK);
        anim = t < 1 ? requestAnimationFrame(step) : null;
      };
      anim = requestAnimationFrame(step);
    },
  };

  // Any input inside the app may change what is shown (hover, panels, buttons).
  const root = canvas.parentElement ?? canvas;
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'click', 'keydown']) {
    root.addEventListener(type, () => invalidate(), { capture: true, passive: true });
  }
  window.addEventListener('keydown', () => invalidate());

  return ctx;
}

/** Keeps renderer and camera in sync with the canvas size, then draws when needed. */
export function startLoop(ctx: SceneContext, onFrame?: () => void): void {
  const { renderer, camera, controls, scene } = ctx;
  const canvas = renderer.domElement;

  const resize = (): void => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      ctx.invalidate();
    }
  };

  renderer.setAnimationLoop(() => {
    resize();
    // Returns true while the camera moves (drag, damping, flights).
    if (controls.update()) ctx.invalidate();
    onFrame?.();
    if (ctx.consumeFrame()) renderer.render(scene, camera);
  });
}
