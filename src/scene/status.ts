import * as THREE from 'three';
import { APARTMENT_STATUSES, type Apartment, type ApartmentStatus } from '../types';

export const STATUS_COLORS: Record<ApartmentStatus, number> = {
  available: 0x2e9e5b,
  reserved: 0xe0b228,
  sold: 0xc8473f,
};

export const STATUS_LABELS: Record<ApartmentStatus, string> = {
  available: 'Satışda',
  reserved: 'Rezervdə',
  sold: 'Satılıb',
};

export function statusCss(status: ApartmentStatus): string {
  return `#${STATUS_COLORS[status].toString(16).padStart(6, '0')}`;
}

/** Self-glow by day (k = 0) and night (k = 1), so statuses stay readable in the dark. */
const GLOW = { normal: [0, 0.55], highlight: [0.45, 0.95] } as const;

/** One normal and one highlighted material per status, shared by all panels. */
function makeMaterials(highlight: boolean): Record<ApartmentStatus, THREE.MeshStandardMaterial> {
  const out = {} as Record<ApartmentStatus, THREE.MeshStandardMaterial>;
  for (const s of APARTMENT_STATUSES) {
    const color = new THREE.Color(STATUS_COLORS[s]);
    out[s] = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.35,
      metalness: 0.1,
      emissive: color,
      emissiveIntensity: (highlight ? GLOW.highlight : GLOW.normal)[0],
    });
  }
  return out;
}

const normalMaterials = makeMaterials(false);
const highlightMaterials = makeMaterials(true);

/** 0 = day .. 1 = night. */
export function setStatusNight(k: number): void {
  for (const s of APARTMENT_STATUSES) {
    normalMaterials[s].emissiveIntensity = THREE.MathUtils.lerp(GLOW.normal[0], GLOW.normal[1], k);
    highlightMaterials[s].emissiveIntensity = THREE.MathUtils.lerp(
      GLOW.highlight[0],
      GLOW.highlight[1],
      k,
    );
  }
}

/**
 * Two independent highlights: the apartment under the pointer and the one whose card is open.
 * A panel is lit if it is either.
 */
export interface StatusView {
  setHover(id: string | null): void;
  setSelected(id: string | null): void;
}

export function applyStatusColors(
  panels: Map<string, THREE.Mesh>,
  apartments: Apartment[],
): StatusView {
  const byId = new Map(apartments.map((a) => [a.id, a]));
  for (const [id, mesh] of panels) {
    const apt = byId.get(id);
    if (apt) mesh.material = normalMaterials[apt.status];
  }

  let hover: string | null = null;
  let selected: string | null = null;
  const repaint = (id: string | null): void => {
    if (!id) return;
    const mesh = panels.get(id);
    const apt = byId.get(id);
    const lit = id === hover || id === selected;
    if (mesh && apt) mesh.material = (lit ? highlightMaterials : normalMaterials)[apt.status];
  };

  return {
    setHover(id) {
      const prev = hover;
      hover = id;
      repaint(prev);
      repaint(id);
    },
    setSelected(id) {
      const prev = selected;
      selected = id;
      repaint(prev);
      repaint(id);
    },
  };
}

/**
 * Finds the apartment under a screen point. Walls and slabs are tested too, so a panel
 * hidden behind the building does not react.
 */
export function createPicker(
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  panels: Map<string, THREE.Mesh>,
  occluders: THREE.Object3D[],
): (clientX: number, clientY: number) => string | null {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const targets: THREE.Object3D[] = [...panels.values(), ...occluders];

  return (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(targets, false)[0];
    const id: unknown = hit?.object.userData.apartmentId;
    return typeof id === 'string' ? id : null;
  };
}
