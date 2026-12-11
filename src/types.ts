/**
 * Types for public/data/project.json.
 *
 * Units: metres. Plan coordinates are [x, z] on the floor plane.
 * Building coordinates have their origin at the building's corner.
 * Apartment-type coordinates are local to the apartment; an apartment is placed with
 *   world = offset + rotateY(local, rotation)
 * where rotation is in degrees, counter-clockwise when seen from above (+y).
 * In local apartment space the facade edge is z = 0 and the balcony sits at z < 0 (outside).
 */

export type Vec2 = [number, number];
export type Polygon = Vec2[];

export type ApartmentStatus = 'available' | 'reserved' | 'sold';

export const APARTMENT_STATUSES: readonly ApartmentStatus[] = ['available', 'reserved', 'sold'];

export interface ProjectInfo {
  name: string;
  currency: string;
  /** Where "Müraciət et" sends the buyer. Without it, only the host page is notified. */
  contact?: { email?: string };
}

export interface Building {
  id: string;
  floors: number;
  floorHeight: number;
  footprint: Polygon;
}

export type FloorFinish = 'wood' | 'tile';

export interface Room {
  name: string;
  polygon: Polygon;
  /** Camera position on the floor plan for the interior tour. */
  hotspot: Vec2;
  /** Floor material in the interior. Default: wood. */
  floor?: FloorFinish;
}

/**
 * An opening in a wall. `position` is a point on a wall line (a room or outline edge);
 * the opening is centred there along the wall.
 */
export interface Opening {
  position: Vec2;
  width: number;
}

export interface Furniture {
  /** File name under public/models/. A simple box of `size` stands in if it is missing. */
  model: string;
  /** Centre of the piece on the floor plan. */
  position: Vec2;
  /** Degrees around +y, counter-clockwise from above. 0 = model front faces +z. */
  rotation: number;
  /** Bounding box [width x, height y, depth z] before rotation; the model is scaled to fit it. */
  size: [number, number, number];
}

export interface Interior {
  doors: Opening[];
  windows: Opening[];
  furniture: Furniture[];
}

export interface Balcony {
  polygon: Polygon;
  hotspot: Vec2;
}

export interface ApartmentType {
  id: string;
  rooms: number;
  /** Living area in m², without the balcony. */
  area: number;
  balconyArea: number;
  outline: Polygon;
  roomsLayout: Room[];
  balcony: Balcony;
  /** Doors, windows and furniture for the interior tour. Types without it have no tour. */
  interior?: Interior;
}

export interface Apartment {
  id: string;
  floor: number;
  type: string;
  offset: Vec2;
  /** Degrees around +y. */
  rotation: number;
  price: number;
  status: ApartmentStatus;
}

/** Simple massing of a neighbouring building: footprint extruded to `height` metres. */
export interface ContextBuilding {
  footprint: Polygon;
  height: number;
}

/**
 * The neighbourhood, in the same coordinates as the building. Only for the view
 * (from the balcony, the windows and the orbit); nothing here is interactive.
 */
export interface Context {
  buildings?: ContextBuilding[];
  /** Flat road / paved areas. */
  roads?: Polygon[];
  /** Tree positions [x, z]. */
  trees?: Vec2[];
}

export interface Project {
  project: ProjectInfo;
  building: Building;
  apartmentTypes: ApartmentType[];
  apartments: Apartment[];
  context?: Context;
}

/**
 * Light runtime check of the loaded JSON. Throws with a readable message on the first
 * problem so a broken project file fails loudly instead of rendering nonsense.
 */
export function validateProject(data: unknown): Project {
  const fail = (msg: string): never => {
    throw new Error(`project.json: ${msg}`);
  };
  if (typeof data !== 'object' || data === null) fail('not an object');
  const p = data as Project;

  if (!p.project?.name) fail('project.name missing');
  const email = p.project.contact?.email;
  if (email !== undefined && !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(email)) {
    fail(`project.contact.email is not a valid address: ${email}`);
  }
  if (!p.building || !(p.building.floors > 0) || !(p.building.floorHeight > 0)) {
    fail('building.floors / building.floorHeight must be positive');
  }
  if (!Array.isArray(p.building.footprint) || p.building.footprint.length < 3) {
    fail('building.footprint needs at least 3 points');
  }
  if (!Array.isArray(p.apartmentTypes) || p.apartmentTypes.length === 0) {
    fail('apartmentTypes is empty');
  }
  if (!Array.isArray(p.apartments)) fail('apartments missing');

  for (const t of p.apartmentTypes) {
    const inner = t.interior;
    if (!inner) continue;
    if (!Array.isArray(inner.doors) || !Array.isArray(inner.windows) || !Array.isArray(inner.furniture)) {
      fail(`type ${t.id}: interior needs doors, windows and furniture arrays`);
    }
    for (const f of inner.furniture) {
      // Plain file names only: models are always loaded from public/models/.
      if (!/^[\w.-]+\.(glb|gltf)$/i.test(f.model)) fail(`type ${t.id}: bad model name ${f.model}`);
      if (!Array.isArray(f.size) || f.size.length !== 3 || f.size.some((v) => !(v > 0))) {
        fail(`type ${t.id}: ${f.model} needs size [w, h, d] > 0`);
      }
    }
  }

  for (const b of p.context?.buildings ?? []) {
    if (!Array.isArray(b.footprint) || b.footprint.length < 3 || !(b.height > 0)) {
      fail('context.buildings: each needs a footprint (3+ points) and height > 0');
    }
  }

  const typeIds = new Set(p.apartmentTypes.map((t) => t.id));
  const aptIds = new Set<string>();
  for (const a of p.apartments) {
    if (aptIds.has(a.id)) fail(`duplicate apartment id ${a.id}`);
    aptIds.add(a.id);
    if (!typeIds.has(a.type)) fail(`apartment ${a.id} has unknown type ${a.type}`);
    if (!APARTMENT_STATUSES.includes(a.status)) fail(`apartment ${a.id} has bad status ${a.status}`);
    if (!Number.isInteger(a.floor) || a.floor < 1 || a.floor > p.building.floors) {
      fail(`apartment ${a.id} floor ${a.floor} is outside 1..${p.building.floors}`);
    }
  }
  return p;
}

export function getApartmentType(project: Project, typeId: string): ApartmentType {
  const t = project.apartmentTypes.find((x) => x.id === typeId);
  if (!t) throw new Error(`Unknown apartment type ${typeId}`);
  return t;
}
