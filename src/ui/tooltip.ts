import type { Apartment, ApartmentType } from '../types';
import { STATUS_LABELS, statusCss } from '../scene/status';
import { formatNumber } from './format';

export interface Tooltip {
  show(apt: Apartment, type: ApartmentType, clientX: number, clientY: number): void;
  hide(): void;
}

export function createTooltip(container: HTMLElement): Tooltip {
  const el = document.createElement('div');
  el.className = 'tooltip';
  el.hidden = true;
  container.appendChild(el);

  return {
    show(apt, type, clientX, clientY) {
      // Built from DOM nodes, not innerHTML: ids come from a JSON file a developer edits.
      el.replaceChildren();
      const title = document.createElement('strong');
      title.textContent = `Mənzil ${apt.id}`;
      const floor = document.createElement('div');
      floor.textContent = `Mərtəbə: ${apt.floor}`;
      const size = document.createElement('div');
      size.textContent = `${formatNumber(type.area)} m² · ${type.rooms} otaq`;
      const status = document.createElement('div');
      status.className = 'tooltip-status';
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = statusCss(apt.status);
      status.append(dot, STATUS_LABELS[apt.status]);
      el.append(title, floor, size, status);
      el.hidden = false;

      // Keep the box inside the container, flipping to the other side of the pointer near edges.
      const box = container.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      let x = clientX - box.left + 14;
      let y = clientY - box.top + 14;
      if (x + w > box.width - 8) x = clientX - box.left - w - 14;
      if (y + h > box.height - 8) y = clientY - box.top - h - 14;
      el.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
    },
    hide() {
      el.hidden = true;
    },
  };
}
