import * as THREE from 'three';
import type { Apartment, Project } from '../types';
import { enableShadows, type SceneContext } from './setup';
import type { InteriorView } from './interior';

/**
 * Interior tour. Three camera modes:
 *   exterior  - the building, normal orbit (state saved on enter, restored on exit)
 *   overview  - "dollhouse": the apartment from above, without ceiling, orbit around it
 *   room      - eye level at a room's hotspot; drag to look around, no zoom/pan
 * All mode changes are smooth camera flights.
 */

const EYE_HEIGHT = 1.6;
const FLIGHT_MS = 900;
/** Wider lens indoors, so a room does not feel like it is seen through a keyhole. */
const ROOM_FOV = 70;
/** On the balcony the buyer can turn this far (radians) left/right from straight out. */
const BALCONY_LOOK_LIMIT = THREE.MathUtils.degToRad(80);
/** In room mode the orbit target sits just in front of the eye, so orbiting = looking around. */
const LOOK_DISTANCE = 0.01;
/** While flying, the look target is kept this far ahead so the view direction stays stable. */
const FLIGHT_LOOK_DISTANCE = 3;

export type TourState = { mode: 'overview' } | { mode: 'room'; index: number };

export interface Tour {
  readonly active: boolean;
  /** Room names in hotspot order (empty until enter() has resolved). */
  readonly rooms: string[];
  enter(apt: Apartment): Promise<void>;
  exit(): Promise<void>;
  overview(): Promise<void>;
  goTo(index: number): Promise<void>;
  /** Hotspot index under a screen point, or null. */
  pick(clientX: number, clientY: number): number | null;
}

interface ControlsConfig {
  minDistance: number;
  maxDistance: number;
  minPolarAngle: number;
  maxPolarAngle: number;
  rotateSpeed: number;
  enableZoom: boolean;
  enablePan: boolean;
  minAzimuthAngle: number;
  maxAzimuthAngle: number;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createTour(
  ctx: SceneContext,
  project: Project,
  exterior: THREE.Object3D,
  onChange: (state: TourState) => void,
): Tour {
  const { camera, controls, scene, renderer } = ctx;
  /** Field of view outside rooms (exterior and overview); rooms use the wider ROOM_FOV. */
  const baseFov = camera.fov;
  const cache = new Map<string, Promise<InteriorView>>();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  let view: InteriorView | null = null;
  let savedCamera: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  let savedControls: ControlsConfig | null = null;
  let roomIndex = -1;
  /** Bumped by every new action, so an older flight or load that finishes late does nothing. */
  let generation = 0;

  const readControls = (): ControlsConfig => ({
    minDistance: controls.minDistance,
    maxDistance: controls.maxDistance,
    minPolarAngle: controls.minPolarAngle,
    maxPolarAngle: controls.maxPolarAngle,
    rotateSpeed: controls.rotateSpeed,
    enableZoom: controls.enableZoom,
    enablePan: controls.enablePan,
    minAzimuthAngle: controls.minAzimuthAngle,
    maxAzimuthAngle: controls.maxAzimuthAngle,
  });
  const applyControls = (c: ControlsConfig): void => {
    Object.assign(controls, c);
    controls.update();
  };

  const load = (apt: Apartment): Promise<InteriorView> => {
    let p = cache.get(apt.id);
    if (!p) {
      // Lazy: interior code, GLTFLoader and models are fetched only when a tour starts.
      p = import('./interior').then(async (m) => {
        const v = await m.buildInterior(project, apt);
        enableShadows(v.group);
        return v;
      });
      p.catch(() => cache.delete(apt.id));
      cache.set(apt.id, p);
    }
    return p;
  };

  /** Animates camera position and look target. Resolves false if another action interrupted it. */
  const fly = (
    toPos: THREE.Vector3,
    toTarget: THREE.Vector3,
    gen: number,
    toFov = baseFov,
  ): Promise<boolean> => {
    const fromFov = camera.fov;
    const fromPos = camera.position.clone();
    const fromTarget = controls.target.clone();
    // Coming from room mode the target is 1 cm ahead: push it out along the same direction.
    if (fromTarget.distanceTo(fromPos) < FLIGHT_LOOK_DISTANCE / 2) {
      const dir = fromTarget.clone().sub(fromPos).normalize();
      fromTarget.copy(fromPos).addScaledVector(dir, FLIGHT_LOOK_DISTANCE);
    }
    controls.enabled = false;
    // The render loop still calls controls.update(); lift its limits so it cannot clamp the flight.
    Object.assign(controls, {
      minDistance: 0,
      maxDistance: Infinity,
      minPolarAngle: 0,
      maxPolarAngle: Math.PI,
      minAzimuthAngle: -Infinity,
      maxAzimuthAngle: Infinity,
    });
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    const start = performance.now();

    return new Promise((resolve) => {
      const step = (): void => {
        if (gen !== generation) {
          resolve(false);
          return;
        }
        const t = Math.min((performance.now() - start) / FLIGHT_MS, 1);
        const k = easeInOut(t);
        camera.position.lerpVectors(fromPos, toPos, k);
        controls.target.lerpVectors(fromTarget, toTarget, k);
        camera.lookAt(controls.target);
        ctx.invalidate();
        if (fromFov !== toFov) {
          camera.fov = fromFov + (toFov - fromFov) * k;
          camera.updateProjectionMatrix();
        }
        if (t < 1) {
          requestAnimationFrame(step);
          return;
        }
        controls.enabled = true;
        controls.enableDamping = damping;
        controls.update();
        resolve(true);
      };
      requestAnimationFrame(step);
    });
  };

  /** Portrait screens see less sideways: step back so the whole apartment fits. */
  const widthFit = (): number => Math.max(1, 0.95 / camera.aspect);

  const overviewPose = (v: InteriorView): { pos: THREE.Vector3; target: THREE.Vector3 } => {
    const r = v.radius * widthFit();
    return {
      pos: v.center
        .clone()
        .addScaledVector(v.facadeDir, r * 1.5)
        .add(new THREE.Vector3(0, r * 2.1, 0)),
      target: v.center.clone(),
    };
  };

  const overviewControls = (v: InteriorView): ControlsConfig => ({
    minDistance: v.radius * 0.4,
    maxDistance: v.radius * 4 * widthFit(),
    minPolarAngle: 0,
    maxPolarAngle: Math.PI / 2 - 0.05,
    rotateSpeed: 1,
    enableZoom: true,
    enablePan: false,
    minAzimuthAngle: -Infinity,
    maxAzimuthAngle: Infinity,
  });

  const roomControls: ControlsConfig = {
    minDistance: LOOK_DISTANCE,
    maxDistance: LOOK_DISTANCE,
    minPolarAngle: Math.PI * 0.15,
    maxPolarAngle: Math.PI * 0.85,
    // Negative: dragging moves the view like a panorama (drag left -> look right).
    rotateSpeed: -0.35,
    enableZoom: false,
    enablePan: false,
    minAzimuthAngle: -Infinity,
    maxAzimuthAngle: Infinity,
  };

  /**
   * The horizontal direction with the most free space in front of the eye, so the buyer
   * arrives looking into the room (through a door or window if that is the longest view)
   * rather than at a wall. Ties go to the facade side.
   */
  const openestDirection = (v: InteriorView, eye: THREE.Vector3): THREE.Vector3 => {
    const best = v.facadeDir.clone();
    let bestDist = -1;
    const STEPS = 16;
    for (let i = 0; i < STEPS; i++) {
      const dir = v.facadeDir
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), (i / STEPS) * Math.PI * 2);
      raycaster.set(eye, dir);
      raycaster.far = v.radius * 4;
      const hit = raycaster.intersectObjects(v.occluders, false)[0];
      const dist = (hit?.distance ?? raycaster.far) - (i === 0 ? 0 : 0.01);
      if (dist > bestDist) {
        bestDist = dist;
        best.copy(dir);
      }
    }
    raycaster.far = Infinity;
    return best;
  };

  const setMarkers = (v: InteriorView, hidden: number): void => {
    v.hotspots.forEach((h, i) => (h.marker.visible = i !== hidden));
    ctx.invalidate();
  };

  /** Resolves true if the flight completed (not interrupted by another action). */
  const flyToOverview = async (): Promise<boolean> => {
    const v = view;
    if (!v) return false;
    const gen = ++generation;
    showInterior(v);
    setCeiling(v, false);
    roomIndex = -1;
    setMarkers(v, -1);
    onChange({ mode: 'overview' });
    const pose = overviewPose(v);
    if (!(await fly(pose.pos, pose.target, gen))) return false;
    applyControls(overviewControls(v));
    return true;
  };
  const overview = async (): Promise<void> => {
    await flyToOverview();
  };

  /**
   * Balcony: outside, so on arrival the interior model is swapped for the real building
   * (neighbouring balconies, slabs, the facade) and the buyer sees the actual view from
   * this floor's height. Looking is limited to the outward half, away from the facade.
   */
  const showInterior = (v: InteriorView): void => {
    v.group.visible = true;
    exterior.visible = false;
    // Whole shadow map on this apartment: sharp sun patches through the windows.
    ctx.focusShadows(v.center, v.radius * 1.6);
  };
  const showBuilding = (v: InteriorView): void => {
    v.group.visible = false;
    exterior.visible = true;
    ctx.focusShadows(null); // balcony view: shadows across the neighbourhood
  };
  const setCeiling = (v: InteriorView, on: boolean): void => {
    v.ceiling.visible = on;
    ctx.invalidate(true);
  };

  const goTo = async (index: number): Promise<void> => {
    const v = view;
    const h = v?.hotspots[index];
    if (!v || !h) return;
    const gen = ++generation;
    const eye = h.floor.clone().setY(h.floor.y + EYE_HEIGHT);
    showInterior(v);

    const dir = h.balcony ? v.facadeDir.clone() : openestDirection(v, eye);

    roomIndex = index;
    setMarkers(v, index);
    onChange({ mode: 'room', index });
    const lookAt = eye.clone().addScaledVector(dir, FLIGHT_LOOK_DISTANCE);
    if (!(await fly(eye, lookAt, gen, ROOM_FOV))) return;
    controls.target.copy(eye).addScaledVector(dir, LOOK_DISTANCE);
    if (h.balcony) {
      showBuilding(v);
      // Azimuth of the camera offset (camera - target), which points back into the flat.
      const back = Math.atan2(-dir.x, -dir.z);
      applyControls({
        ...roomControls,
        minAzimuthAngle: back - BALCONY_LOOK_LIMIT,
        maxAzimuthAngle: back + BALCONY_LOOK_LIMIT,
      });
    } else {
      setCeiling(v, true);
      applyControls(roomControls);
    }
  };

  const enter = async (apt: Apartment): Promise<void> => {
    const gen = ++generation;
    const v = await load(apt);
    if (gen !== generation) return;

    if (view && view !== v) scene.remove(view.group);
    if (!savedCamera) {
      savedCamera = { position: camera.position.clone(), target: controls.target.clone() };
      savedControls = readControls();
    }
    view = v;
    scene.add(v.group);
    showInterior(v);
    await overview();
  };

  const exit = async (): Promise<void> => {
    const v = view;
    if (!v) return;
    // From a room, rise to the overview first; give up if the buyer picked a room meanwhile.
    if (roomIndex >= 0 && !(await flyToOverview())) return;
    const gen = ++generation;
    // Swap back to the building first, then fly out to where the buyer was.
    scene.remove(v.group);
    view = null;
    roomIndex = -1;
    exterior.visible = true;
    ctx.focusShadows(null);
    if (savedCamera && savedControls) {
      const cam = savedCamera;
      const cfg = savedControls;
      savedCamera = null;
      savedControls = null;
      if (await fly(cam.position, cam.target, gen)) applyControls(cfg);
    }
  };

  const pick = (clientX: number, clientY: number): number | null => {
    const v = view;
    if (!v) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const targets = [...v.hotspots.filter((h) => h.marker.visible).map((h) => h.marker), ...v.occluders];
    // Nearest hit wins: a marker, or a wall that hides it.
    const idx: unknown = raycaster.intersectObjects(targets, true)[0]?.object.userData.hotspotIndex;
    return typeof idx === 'number' ? idx : null;
  };

  return {
    get active() {
      return view !== null;
    },
    get rooms() {
      return view ? view.hotspots.map((h) => h.name) : [];
    },
    enter,
    exit,
    overview,
    goTo,
    pick,
  };
}
