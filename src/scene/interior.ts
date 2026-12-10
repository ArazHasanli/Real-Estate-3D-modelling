import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Apartment, ApartmentType, Furniture, Opening, Polygon, Project, Vec2 } from '../types';
import { getApartmentType } from '../types';
import {
  RAILING_HEIGHT,
  RAILING_THICKNESS,
  SLAB_THICKNESS,
  apartmentMatrix,
  extrudeXZ,
  mergedMesh,
  railingEdges,
  segmentBox,
} from './geometry';
import { railingMaterial } from './building';

/**
 * Builds one apartment's interior from its type's roomsLayout + interior block:
 * floors per room, walls along every room/outline edge with door and window openings cut out,
 * glass in the windows, the balcony, and furniture (GLB, or a box if the file is missing).
 *
 * This module is loaded lazily (dynamic import) when a tour starts, so it and GLTFLoader
 * stay out of the main bundle.
 */

/** Visual detailing; layout comes from project.json. */
const WALL_THICKNESS = 0.12;
const FLOOR_THICKNESS = 0.02;
const CEILING_THICKNESS = 0.05;
const DOOR_HEIGHT = 2.1;
const WINDOW_SILL = 0.9;
const WINDOW_HEAD = 2.3;
const ON_WALL_TOLERANCE = 0.05;

const materials = {
  wall: new THREE.MeshStandardMaterial({ color: 0xf3f0ea, roughness: 0.95 }),
  wood: new THREE.MeshStandardMaterial({ color: 0xb98b5e, roughness: 0.7 }),
  tile: new THREE.MeshStandardMaterial({ color: 0xd8dcdf, roughness: 0.5 }),
  base: new THREE.MeshStandardMaterial({ color: 0xc9c2b6, roughness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0xbfd9ea,
    roughness: 0.05,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  }),
  placeholder: new THREE.MeshStandardMaterial({ color: 0xd6c7ae, roughness: 0.8 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 1 }),
};

// ---------------------------------------------------------------------------
// Walls: every polygon edge becomes part of a wall line; collinear overlapping
// edges (a wall shared by two rooms) are merged so each wall is built once.
// ---------------------------------------------------------------------------

interface WallOpening {
  from: number;
  to: number;
  bottom: number;
  top: number;
  glass: boolean;
}

interface WallLine {
  dir: Vec2;
  normal: Vec2;
  /** Signed distance of the line from the origin along `normal`. */
  offset: number;
  intervals: [number, number][];
  openings: WallOpening[];
}

const round = (v: number): string => (Math.round(v * 1e4) / 1e4).toFixed(4);

function collectWallLines(polys: Polygon[]): WallLine[] {
  const lines = new Map<string, WallLine>();
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      let dx = b[0] - a[0];
      let dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      dx /= len;
      dz /= len;
      // One canonical direction per line, so a-b and b-a land on the same key.
      if (dx < -1e-6 || (Math.abs(dx) < 1e-6 && dz < 0)) {
        dx = -dx;
        dz = -dz;
      }
      const normal: Vec2 = [-dz, dx];
      const offset = normal[0] * a[0] + normal[1] * a[1];
      const key = `${round(dx)}|${round(dz)}|${round(offset)}`;
      let line = lines.get(key);
      if (!line) {
        line = { dir: [dx, dz], normal, offset, intervals: [], openings: [] };
        lines.set(key, line);
      }
      const ta = dx * a[0] + dz * a[1];
      const tb = dx * b[0] + dz * b[1];
      line.intervals.push([Math.min(ta, tb), Math.max(ta, tb)]);
    }
  }
  for (const line of lines.values()) {
    line.intervals.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const iv of line.intervals) {
      const last = merged[merged.length - 1];
      if (last && iv[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], iv[1]);
      else merged.push([iv[0], iv[1]]);
    }
    line.intervals = merged;
  }
  return [...lines.values()];
}

function attachOpening(
  lines: WallLine[],
  op: Opening,
  bottom: number,
  top: number,
  glass: boolean,
): void {
  const [px, pz] = op.position;
  for (const line of lines) {
    if (Math.abs(line.normal[0] * px + line.normal[1] * pz - line.offset) > ON_WALL_TOLERANCE) continue;
    const t = line.dir[0] * px + line.dir[1] * pz;
    if (!line.intervals.some(([t0, t1]) => t >= t0 - 1e-3 && t <= t1 + 1e-3)) continue;
    line.openings.push({ from: t - op.width / 2, to: t + op.width / 2, bottom, top, glass });
    return;
  }
  console.warn(`Opening at [${px}, ${pz}] is not on any wall; ignored.`);
}

function wallGeometry(lines: WallLine[], height: number, y0: number) {
  const walls: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  for (const line of lines) {
    const at = (t: number): Vec2 => [
      line.normal[0] * line.offset + line.dir[0] * t,
      line.normal[1] * line.offset + line.dir[1] * t,
    ];
    const piece = (from: number, to: number, bottom: number, top: number): void => {
      if (to - from > 1e-3 && top - bottom > 1e-3) {
        walls.push(segmentBox(at(from), at(to), top - bottom, WALL_THICKNESS, y0 + bottom));
      }
    };
    const openings = [...line.openings].sort((p, q) => p.from - q.from);
    for (const [t0, t1] of line.intervals) {
      // Extend by half a wall at both ends so corners close.
      let cursor = t0 - WALL_THICKNESS / 2;
      const end = t1 + WALL_THICKNESS / 2;
      for (const op of openings) {
        if (op.to <= t0 || op.from >= t1) continue;
        piece(cursor, op.from, 0, height);
        piece(op.from, op.to, 0, op.bottom); // sill
        piece(op.from, op.to, op.top, height); // lintel
        if (op.glass) {
          glass.push(segmentBox(at(op.from), at(op.to), op.top - op.bottom, 0.02, y0 + op.bottom));
        }
        cursor = op.to;
      }
      piece(cursor, end, 0, height);
    }
  }
  return { walls, glass };
}

// ---------------------------------------------------------------------------
// Furniture
// ---------------------------------------------------------------------------

const loader = new GLTFLoader();
const modelCache = new Map<string, Promise<THREE.Object3D | null>>();

/** Loads a model once; resolves to null if the file is missing or not a valid glTF. */
function loadModel(file: string): Promise<THREE.Object3D | null> {
  let p = modelCache.get(file);
  if (!p) {
    p = loader
      .loadAsync(`${import.meta.env.BASE_URL}models/${file}`)
      .then((gltf) => gltf.scene as THREE.Object3D)
      .catch(() => {
        console.info(`Model ${file} tapılmadı, sadə qutu göstərilir.`);
        return null;
      });
    modelCache.set(file, p);
  }
  return p;
}

/** Scales `obj` uniformly to fit `size`, then centres it on x/z with its bottom at y = 0. */
function fitToSize(obj: THREE.Object3D, size: [number, number, number]): THREE.Object3D {
  const box = new THREE.Box3().setFromObject(obj);
  const s = box.getSize(new THREE.Vector3());
  const k = Math.min(size[0] / (s.x || 1), size[1] / (s.y || 1), size[2] / (s.z || 1));
  obj.scale.multiplyScalar(k);
  box.setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  const pivot = new THREE.Group();
  pivot.add(obj);
  return pivot;
}

async function placeFurniture(item: Furniture, floorY: number): Promise<THREE.Object3D> {
  const proto = await loadModel(item.model);
  let obj: THREE.Object3D;
  if (proto) {
    obj = fitToSize(proto.clone(true), item.size);
  } else {
    const [w, h, d] = item.size;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.placeholder);
    box.position.y = h / 2;
    obj = new THREE.Group().add(box);
  }
  obj.name = item.model;
  obj.rotation.y = THREE.MathUtils.degToRad(item.rotation);
  obj.position.set(item.position[0], floorY, item.position[1]);
  return obj;
}

// ---------------------------------------------------------------------------

export interface Hotspot {
  name: string;
  /** World-space point on the finished floor. */
  floor: THREE.Vector3;
  marker: THREE.Object3D;
  /** The balcony: outside, so the real building is shown around it instead of the interior. */
  balcony: boolean;
}

export interface InteriorView {
  group: THREE.Group;
  /** World-space centre of the apartment floor (at floor level). */
  center: THREE.Vector3;
  /** Rough world-space size, for camera framing. */
  radius: number;
  /** Shown only when the camera is inside (eye level); hidden in the overview from above. */
  ceiling: THREE.Object3D;
  /** One per room in roomsLayout order, then the balcony last. */
  hotspots: Hotspot[];
  /** Opaque meshes that block clicks on markers behind them. */
  occluders: THREE.Object3D[];
  /** World-space unit vector from the apartment towards the outside (through the facade). */
  facadeDir: THREE.Vector3;
}

const markerMaterial = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
});
const markerRing = new THREE.RingGeometry(0.22, 0.32, 40).rotateX(-Math.PI / 2);
const markerDot = new THREE.CircleGeometry(0.1, 24).rotateX(-Math.PI / 2);
/** A flat, larger invisible disc so the marker is easy to hit with a finger. */
const markerHit = new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2);

function makeMarker(index: number): THREE.Object3D {
  const g = new THREE.Group();
  g.add(
    new THREE.Mesh(markerRing, markerMaterial),
    new THREE.Mesh(markerDot, markerMaterial),
    new THREE.Mesh(markerHit, new THREE.MeshBasicMaterial({ visible: false })),
  );
  for (const child of g.children) child.userData.hotspotIndex = index;
  g.renderOrder = 2;
  return g;
}

export function hasInterior(type: ApartmentType): boolean {
  return Boolean(type.interior);
}

export async function buildInterior(project: Project, apt: Apartment): Promise<InteriorView> {
  const type = getApartmentType(project, apt.type);
  const interior = type.interior;
  if (!interior) throw new Error(`Type ${type.id} has no interior`);

  const fh = project.building.floorHeight;
  const floorTop = SLAB_THICKNESS;
  const wallHeight = fh - SLAB_THICKNESS;
  const group = new THREE.Group();
  group.name = `interior-${apt.id}`;

  // Structural slab under the whole apartment and the balcony, then finished floors per room.
  const baseGeos = [
    extrudeXZ(type.outline, 0, SLAB_THICKNESS),
    extrudeXZ(type.balcony.polygon, 0, SLAB_THICKNESS),
  ];
  const wood: THREE.BufferGeometry[] = [];
  const tile: THREE.BufferGeometry[] = [];
  for (const room of type.roomsLayout) {
    (room.floor === 'tile' ? tile : wood).push(
      extrudeXZ(room.polygon, floorTop, floorTop + FLOOR_THICKNESS),
    );
  }

  // Walls with openings. The outline is included so exterior walls exist even where no room touches.
  const lines = collectWallLines([type.outline, ...type.roomsLayout.map((r) => r.polygon)]);
  for (const d of interior.doors) attachOpening(lines, d, 0, DOOR_HEIGHT, false);
  const windowTop = Math.min(WINDOW_HEAD, wallHeight - 0.1);
  for (const w of interior.windows) attachOpening(lines, w, WINDOW_SILL, windowTop, true);
  const { walls, glass } = wallGeometry(lines, wallHeight, floorTop);

  const railings = railingEdges(type.balcony.polygon).map(([a, b]) =>
    segmentBox(a, b, RAILING_HEIGHT, RAILING_THICKNESS, SLAB_THICKNESS),
  );

  const wallMesh = mergedMesh(walls, materials.wall, 'walls');
  for (const mesh of [
    mergedMesh(baseGeos, materials.base, 'base'),
    mergedMesh(wood, materials.wood, 'floor-wood'),
    mergedMesh(tile, materials.tile, 'floor-tile'),
    wallMesh,
    mergedMesh(glass, materials.glass, 'glass'),
    mergedMesh(railings, railingMaterial, 'railings'),
  ]) {
    if (mesh) group.add(mesh);
  }

  const ceiling = new THREE.Mesh(
    extrudeXZ(type.outline, fh - CEILING_THICKNESS, fh),
    materials.ceiling,
  );
  ceiling.name = 'ceiling';
  ceiling.visible = false;
  group.add(ceiling);
  // Soft fill so rooms are not dark under the ceiling. Lives in the group, so it is
  // only in the scene while the interior is shown. Proper lighting: milestone 8.
  group.add(new THREE.AmbientLight(0xfff6ea, 0.9));

  const floorLevel = floorTop + FLOOR_THICKNESS;
  const furniture = await Promise.all(interior.furniture.map((f) => placeFurniture(f, floorLevel)));
  for (const f of furniture) group.add(f);

  // Rooms first (roomsLayout order), then the balcony. The balcony has no finished floor.
  const spots = [
    ...type.roomsLayout.map((r) => ({ name: r.name, at: r.hotspot, level: floorLevel, balcony: false })),
    { name: 'Balkon', at: type.balcony.hotspot, level: floorTop, balcony: true },
  ];
  const markers = spots.map((s, i) => {
    const m = makeMarker(i);
    m.position.set(s.at[0], s.level + 0.01, s.at[1]);
    group.add(m);
    return m;
  });

  // Local apartment space -> world.
  const floorY = (apt.floor - 1) * fh;
  const toWorld = apartmentMatrix(apt, floorY);
  group.applyMatrix4(toWorld);
  group.updateMatrixWorld(true);

  const hotspots: Hotspot[] = spots.map((s, i) => ({
    name: s.name,
    floor: new THREE.Vector3(s.at[0], s.level, s.at[1]).applyMatrix4(toWorld),
    marker: markers[i]!,
    balcony: s.balcony,
  }));

  const bounds = new THREE.Box3().setFromObject(group);
  const center = bounds.getCenter(new THREE.Vector3());
  center.y = floorY + floorTop;
  const size = bounds.getSize(new THREE.Vector3());
  const facadeDir = new THREE.Vector3(0, 0, -1).transformDirection(toWorld);

  return {
    group,
    center,
    radius: Math.max(size.x, size.z) / 2,
    ceiling,
    hotspots,
    occluders: wallMesh ? [wallMesh] : [],
    facadeDir,
  };
}
