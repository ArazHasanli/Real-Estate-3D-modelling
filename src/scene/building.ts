import * as THREE from 'three';
import { getApartmentType, type Polygon, type Project, type Vec2 } from '../types';
import {
  EPS,
  RAILING_HEIGHT,
  RAILING_THICKNESS,
  SLAB_THICKNESS,
  apartmentMatrix,
  extrudeXZ,
  mergeClean,
  mergedMesh,
  offsetPolygon,
  railingEdges,
  segmentBox,
} from './geometry';

/**
 * Builds the building exterior from project.json:
 *   - wall body: the footprint extruded to full height
 *   - floor slabs: the footprint, slightly enlarged, at every floor level plus the roof
 *   - apartment facade panels: one mesh per apartment on its facade edge (local z = 0),
 *     tagged with userData.apartmentId so they can be coloured and raycast
 *   - balconies: the type's balcony polygon as a slab plus a glass railing
 *
 * All sizes come from the JSON. The constants below are only visual detailing.
 */
const SLAB_OVERHANG = 0.15;
const PANEL_DEPTH = 0.1;
const PANEL_MARGIN = 0.1;

export interface BuildingMeshes {
  group: THREE.Group;
  /** One facade mesh per apartment, keyed by apartment id. */
  apartmentPanels: Map<string, THREE.Mesh>;
  /** Opaque meshes that hide panels behind them (walls, slabs) for raycasting. */
  occluders: THREE.Mesh[];
}

const materials = {
  wall: new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.9 }),
  slab: new THREE.MeshStandardMaterial({ color: 0xc9c2b6, roughness: 0.85 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x7d93a6, roughness: 0.35, metalness: 0.1 }),
};

/** Glass railing material, shared with the interior's balcony. */
export const railingMaterial = new THREE.MeshStandardMaterial({
  color: 0xa9c1d1,
  roughness: 0.2,
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
});

/** Edges of the outline that lie on the facade line z = 0, ordered by x. */
function facadeEdges(outline: Polygon): [Vec2, Vec2][] {
  const edges: [Vec2, Vec2][] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    if (Math.abs(a[1]) < EPS && Math.abs(b[1]) < EPS && Math.abs(a[0] - b[0]) > EPS) {
      edges.push(a[0] < b[0] ? [a, b] : [b, a]);
    }
  }
  return edges;
}

export function buildBuilding(project: Project): BuildingMeshes {
  const { building } = project;
  const fh = building.floorHeight;
  const totalHeight = building.floors * fh;

  const group = new THREE.Group();
  group.name = `building-${building.id}`;

  // Wall body and slabs: static, merged per material to keep draw calls low on phones.
  const wallGeos = [extrudeXZ(building.footprint, 0, totalHeight)];
  const slabGeos: THREE.BufferGeometry[] = [];
  const slabOutline = offsetPolygon(building.footprint, SLAB_OVERHANG);
  for (let i = 0; i <= building.floors; i++) {
    const y = i * fh;
    slabGeos.push(extrudeXZ(slabOutline, y, y + SLAB_THICKNESS));
  }
  const railingGeos: THREE.BufferGeometry[] = [];

  const apartmentPanels = new Map<string, THREE.Mesh>();
  const panelGroup = new THREE.Group();
  panelGroup.name = 'apartments';

  for (const apt of project.apartments) {
    const type = getApartmentType(project, apt.type);
    const floorY = (apt.floor - 1) * fh;
    const m = apartmentMatrix(apt, floorY);

    // Facade panel: covers the apartment's facade edges between the slabs.
    const panelHeight = fh - SLAB_THICKNESS;
    const parts = facadeEdges(type.outline).map(([a, b]) =>
      segmentBox(
        [a[0] + PANEL_MARGIN, -PANEL_DEPTH / 2],
        [b[0] - PANEL_MARGIN, -PANEL_DEPTH / 2],
        panelHeight,
        PANEL_DEPTH,
        SLAB_THICKNESS,
      ),
    );
    if (parts.length > 0) {
      const panelGeo = parts.length === 1 ? parts[0]! : mergeClean(parts);
      panelGeo.applyMatrix4(m);
      const panel = new THREE.Mesh(panelGeo, materials.panel);
      panel.name = apt.id;
      panel.userData.apartmentId = apt.id;
      panelGroup.add(panel);
      apartmentPanels.set(apt.id, panel);
    }

    // Balcony slab and railing.
    const balcony = type.balcony.polygon;
    slabGeos.push(extrudeXZ(balcony, 0, SLAB_THICKNESS).applyMatrix4(m));
    for (const [a, b] of railingEdges(balcony)) {
      railingGeos.push(
        segmentBox(a, b, RAILING_HEIGHT, RAILING_THICKNESS, SLAB_THICKNESS).applyMatrix4(m),
      );
    }
  }

  const occluders: THREE.Mesh[] = [];
  for (const mesh of [
    mergedMesh(wallGeos, materials.wall, 'walls'),
    mergedMesh(slabGeos, materials.slab, 'slabs'),
  ]) {
    if (mesh) {
      group.add(mesh);
      occluders.push(mesh);
    }
  }
  // Railings are see-through glass, so they are not occluders.
  const railings = mergedMesh(railingGeos, railingMaterial, 'railings');
  if (railings) group.add(railings);
  group.add(panelGroup);

  return { group, apartmentPanels, occluders };
}
