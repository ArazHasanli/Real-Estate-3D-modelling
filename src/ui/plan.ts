import type { ApartmentType, Polygon } from '../types';
import { formatNumber } from './format';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** SVG units are metres. Plan y = -z, so the facade and balcony end up at the bottom. */
const PAD = 0.6;
const LABEL_SIZE = 0.42;

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function points(poly: Polygon): string {
  return poly.map(([x, z]) => `${x},${-z}`).join(' ');
}

/** Area and centroid of a simple polygon (shoelace formula). */
export function polygonStats(poly: Polygon): { area: number; cx: number; cz: number } {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i]!;
    const [x2, z2] = poly[(i + 1) % poly.length]!;
    const cross = x1 * z2 - x2 * z1;
    a += cross;
    cx += (x1 + x2) * cross;
    cz += (z1 + z2) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-9) {
    const n = poly.length || 1;
    return {
      area: 0,
      cx: poly.reduce((s, p) => s + p[0], 0) / n,
      cz: poly.reduce((s, p) => s + p[1], 0) / n,
    };
  }
  return { area: Math.abs(a), cx: cx / (6 * a), cz: cz / (6 * a) };
}

function label(name: string, area: number, cx: number, cz: number): SVGTextElement {
  const text = svg('text', { x: cx, y: -cz, class: 'plan-label' });
  const line1 = svg('tspan', { x: cx, dy: `${-LABEL_SIZE * 0.2}` });
  line1.textContent = name;
  const line2 = svg('tspan', { x: cx, dy: `${LABEL_SIZE * 1.25}`, class: 'plan-area' });
  line2.textContent = `${formatNumber(area)} m²`;
  text.append(line1, line2);
  return text;
}

/** Builds a 2D floor plan from the apartment type's outline, rooms and balcony. */
export function renderPlan(type: ApartmentType): SVGSVGElement {
  const all = [...type.outline, ...type.balcony.polygon];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => -p[1]);
  const minX = Math.min(...xs) - PAD;
  const minY = Math.min(...ys) - PAD;
  const w = Math.max(...xs) - Math.min(...xs) + PAD * 2;
  const h = Math.max(...ys) - Math.min(...ys) + PAD * 2;

  const root = svg('svg', {
    viewBox: `${minX} ${minY} ${w} ${h}`,
    class: 'plan',
    role: 'img',
    'aria-label': 'Mənzilin planı',
    // Presentation attribute in metres; CSS must not set font-size on the plan text itself.
    'font-size': LABEL_SIZE,
  });

  const balconyStats = polygonStats(type.balcony.polygon);
  root.append(svg('polygon', { points: points(type.balcony.polygon), class: 'plan-balcony' }));
  for (const room of type.roomsLayout) {
    root.append(svg('polygon', { points: points(room.polygon), class: 'plan-room' }));
  }
  root.append(svg('polygon', { points: points(type.outline), class: 'plan-outline' }));

  for (const room of type.roomsLayout) {
    const s = polygonStats(room.polygon);
    root.append(label(room.name, s.area, s.cx, s.cz));
  }
  root.append(label('Balkon', balconyStats.area, balconyStats.cx, balconyStats.cz));
  return root;
}
