import * as THREE from 'three';
import type { Context, Polygon } from '../types';
import { extrudeXZ, mergedMesh, signedArea } from './geometry';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Neighbourhood from project.json `context`: massing of neighbouring buildings, roads and trees.
 * It is what the buyer sees from the balcony and windows, so it stays visible in every mode.
 * Merged / instanced to a handful of draw calls for phones.
 */
const ROAD_HEIGHT = 0.03;
const TRUNK_HEIGHT = 1.6;
const CROWN_HEIGHT = 4.5;
const CROWN_RADIUS = 1.8;

/** Facade texture: one tile = one window bay, TILE metres wide and one storey high. */
const TILE = 3;
const TILES = 4; // texture holds 4 x 4 bays so lit windows do not repeat too visibly
const PX = 32; // pixels per bay
const LIT_SHARE = 0.45;

const NIGHT_GLOW = 1.4;

/**
 * Procedural facade: plaster with darker glass by day (map), and a random subset of
 * windows that glow at night (emissiveMap). Seeded, so it looks the same every visit.
 */
function facadeTextures(): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const size = TILES * PX;
  const day = document.createElement('canvas');
  const glow = document.createElement('canvas');
  day.width = day.height = glow.width = glow.height = size;
  const d = day.getContext('2d')!;
  const g = glow.getContext('2d')!;
  d.fillStyle = '#d9d4cb';
  d.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);

  let seed = 7;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let row = 0; row < TILES; row++) {
    for (let col = 0; col < TILES; col++) {
      const x = col * PX + PX * 0.22;
      const y = row * PX + PX * 0.28;
      const w = PX * 0.56;
      const h = PX * 0.48;
      d.fillStyle = '#7f8b96';
      d.fillRect(x, y, w, h);
      if (rand() < LIT_SHARE) {
        g.fillStyle = rand() < 0.7 ? '#ffcf8a' : '#fff1d6';
        g.fillRect(x, y, w, h);
      }
    }
  }
  const setup = (c: HTMLCanvasElement): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / (TILE * TILES), 1 / (TILE * TILES)); // UVs below are in metres
    t.anisotropy = 4;
    return t;
  };
  return { map: setup(day), emissive: setup(glow) };
}

/** Vertical walls of an extruded footprint, with UVs in metres (u along the wall, v up). */
function wallsWithUv(footprint: Polygon, height: number): THREE.BufferGeometry {
  // Outward normal side depends on winding.
  const sign = signedArea(footprint) >= 0 ? 1 : -1;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  let u0 = 0;
  for (let i = 0; i < footprint.length; i++) {
    const [ax, az] = footprint[i]!;
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const nx = (sign * (bz - az)) / len;
    const nz = (-sign * (bx - ax)) / len;
    // Two triangles, counter-clockwise seen from outside.
    const quad =
      sign > 0
        ? [ax, 0, az, ax, height, az, bx, 0, bz, bx, 0, bz, ax, height, az, bx, height, bz]
        : [ax, 0, az, bx, 0, bz, ax, height, az, bx, 0, bz, bx, height, bz, ax, height, az];
    const quv =
      sign > 0
        ? [u0, 0, u0, height, u0 + len, 0, u0 + len, 0, u0, height, u0 + len, height]
        : [u0, 0, u0 + len, 0, u0, height, u0 + len, 0, u0 + len, height, u0, height];
    pos.push(...quad);
    uv.push(...quv);
    for (let k = 0; k < 6; k++) nor.push(nx, 0, nz);
    u0 += len;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

export interface ContextMeshes {
  group: THREE.Group;
  /** Opaque meshes that can hide the building's apartments (for hover/click). */
  occluders: THREE.Mesh[];
  /** 0 = day .. 1 = night: lights the windows of the neighbouring buildings. */
  setNight(k: number): void;
}

export function buildContext(context: Context | undefined): ContextMeshes {
  const group = new THREE.Group();
  group.name = 'context';
  const occluders: THREE.Mesh[] = [];
  const noop = { group, occluders, setNight: () => {} };
  if (!context) return noop;

  const roof = new THREE.MeshStandardMaterial({ color: 0xc8c2b8, roughness: 0.95 });
  const tex = facadeTextures();
  const facade = new THREE.MeshStandardMaterial({
    map: tex.map,
    emissiveMap: tex.emissive,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.9,
  });

  const buildings = context.buildings ?? [];
  if (buildings.length > 0) {
    const walls = mergeGeometries(buildings.map((b) => wallsWithUv(b.footprint, b.height)));
    const roofs = mergedMesh(
      buildings.map((b) => extrudeXZ(b.footprint, b.height - 0.05, b.height)),
      roof,
      'context-roofs',
    );
    if (walls) {
      const mesh = new THREE.Mesh(walls, facade);
      mesh.name = 'context-walls';
      group.add(mesh);
      occluders.push(mesh);
    }
    if (roofs) group.add(roofs);
  }

  const roads = mergedMesh(
    (context.roads ?? []).map((r) => extrudeXZ(r, 0, ROAD_HEIGHT)),
    new THREE.MeshStandardMaterial({ color: 0x8c9196, roughness: 1 }),
    'context-roads',
  );
  if (roads) group.add(roads);

  const trees = context.trees ?? [];
  if (trees.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.2, TRUNK_HEIGHT, 6).translate(
      0,
      TRUNK_HEIGHT / 2,
      0,
    );
    const crownGeo = new THREE.IcosahedronGeometry(1, 0)
      .scale(CROWN_RADIUS, CROWN_HEIGHT / 2, CROWN_RADIUS)
      .translate(0, TRUNK_HEIGHT + CROWN_HEIGHT / 2 - 0.3, 0);
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x6b5443, roughness: 1 }),
      trees.length,
    );
    const crowns = new THREE.InstancedMesh(
      crownGeo,
      new THREE.MeshStandardMaterial({ color: 0x5f8a55, roughness: 1, flatShading: true }),
      trees.length,
    );
    const m = new THREE.Matrix4();
    trees.forEach(([x, z], i) => {
      // Small deterministic variation so the rows do not look copy-pasted.
      const s = 0.8 + ((Math.sin(x * 12.9898 + z * 78.233) + 1) / 2) * 0.45;
      m.makeScale(s, s, s).setPosition(x, 0, z);
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
    });
    trunks.name = 'context-trunks';
    crowns.name = 'context-crowns';
    group.add(trunks, crowns);
  }

  return {
    group,
    occluders,
    setNight(k) {
      facade.emissiveIntensity = k * NIGHT_GLOW;
    },
  };
}
