import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Apartment, Polygon, Vec2 } from '../types';

/** Shared geometry helpers for the exterior (building.ts) and the interior (interior.ts). */

/** Visual detailing, not layout: layout always comes from project.json. */
export const SLAB_THICKNESS = 0.25;
export const RAILING_HEIGHT = 1.0;
export const RAILING_THICKNESS = 0.05;
export const EPS = 1e-6;

/** Signed area on the x/z plane; positive for the winding used in the demo data. */
export function signedArea(poly: Polygon): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i]!;
    const [x2, z2] = poly[(i + 1) % poly.length]!;
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

/** Moves every edge of a simple polygon outward by `d` (miter joins). */
export function offsetPolygon(poly: Polygon, d: number): Polygon {
  const sign = signedArea(poly) >= 0 ? 1 : -1;
  const n = poly.length;
  const normal = (a: Vec2, b: Vec2): Vec2 => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    return [(sign * dz) / len, (-sign * dx) / len];
  };
  return poly.map((cur, i) => {
    const prev = poly[(i - 1 + n) % n]!;
    const next = poly[(i + 1) % n]!;
    const n1 = normal(prev, cur);
    const n2 = normal(cur, next);
    const k = d / Math.max(1 + n1[0] * n2[0] + n1[1] * n2[1], 0.2);
    return [cur[0] + (n1[0] + n2[0]) * k, cur[1] + (n1[1] + n2[1]) * k];
  });
}

/** Extrudes a polygon on the x/z plane between heights `bottom` and `top`. */
export function extrudeXZ(poly: Polygon, bottom: number, top: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false });
  // Shape (x, z) -> world (x, -depth, z): the extrusion now hangs below y = 0.
  geo.rotateX(Math.PI / 2);
  geo.translate(0, top, 0);
  return geo;
}

/** A box spanning the segment a-b on the x/z plane, standing on height y. */
export function segmentBox(
  a: Vec2,
  b: Vec2,
  height: number,
  depth: number,
  y: number,
): THREE.BufferGeometry {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const geo = new THREE.BoxGeometry(Math.hypot(dx, dz), height, depth);
  geo.rotateY(Math.atan2(-dz, dx));
  geo.translate((a[0] + b[0]) / 2, y + height / 2, (a[1] + b[1]) / 2);
  return geo;
}

/** Local apartment space -> building space: world = offset + rotateY(local, rotation). */
export function apartmentMatrix(apt: Apartment, floorY: number): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeTranslation(apt.offset[0], floorY, apt.offset[1])
    .multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(apt.rotation)));
}

/** Edges of a balcony that are not on the facade line z = 0, i.e. the ones that need a railing. */
export function railingEdges(balcony: Polygon): [Vec2, Vec2][] {
  const edges: [Vec2, Vec2][] = [];
  for (let i = 0; i < balcony.length; i++) {
    const a = balcony[i]!;
    const b = balcony[(i + 1) % balcony.length]!;
    const onFacade = Math.abs(a[1]) < EPS && Math.abs(b[1]) < EPS;
    if (!onFacade) edges.push([a, b]);
  }
  return edges;
}

/** Merges geometries of mixed origin (Extrude/Box) into one, keeping only position + normal. */
export function mergeClean(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const cleaned = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const key of Object.keys(ng.attributes)) {
      if (key !== 'position' && key !== 'normal') ng.deleteAttribute(key);
    }
    ng.clearGroups();
    return ng;
  });
  const merged = mergeGeometries(cleaned, false);
  if (!merged) throw new Error('Could not merge geometry');
  return merged;
}

export function mergedMesh(
  geos: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
): THREE.Mesh | null {
  if (geos.length === 0) return null;
  const mesh = new THREE.Mesh(mergeClean(geos), material);
  mesh.name = name;
  return mesh;
}
