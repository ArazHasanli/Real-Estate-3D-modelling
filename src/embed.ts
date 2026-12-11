/**
 * Embedding support: URL parameters, messages to/from the host page (when inside an iframe),
 * and the inquiry e-mail link.
 *
 * Messages sent to the host page (window.parent), all with `source: 're3d'`:
 *   { type: 'ready', project }                       scene loaded
 *   { type: 'apartmentSelected', apartment }         card opened
 *   { type: 'inquiry', apartment }                   "Müraciət et" pressed
 * Message accepted from the host page:
 *   { source: 're3d-host', type: 'openApartment', id: 'A-3-02' }
 *
 * The payload holds only public listing data (id, floor, rooms, area, price, status), so it is
 * posted with targetOrigin '*': the widget does not know which site embeds it.
 */
import type { Apartment, ApartmentType, Project } from './types';
import { formatNumber } from './ui/format';

export const isEmbedded = ((): boolean => {
  try {
    return window.self !== window.top;
  } catch {
    return true; // cross-origin parent: accessing window.top throws
  }
})();

export interface EmbedParams {
  /** Apartment id whose card opens on load (?apartment=A-3-02). */
  apartment: string | null;
  /** Project file under data/ (?project=other.json). Plain file names only. */
  projectFile: string;
}

export function readParams(): EmbedParams {
  const q = new URLSearchParams(window.location.search);
  const file = q.get('project');
  // Only a plain file name inside data/: never a URL or a path, so an embed link
  // cannot make the widget load someone else's data.
  const safe = file && /^[\w-]+\.json$/.test(file) ? file : 'project.json';
  return { apartment: q.get('apartment'), projectFile: safe };
}

export interface ApartmentSummary {
  id: string;
  floor: number;
  rooms: number;
  area: number;
  price: number;
  currency: string;
  status: Apartment['status'];
}

export function summarize(project: Project, apt: Apartment, type: ApartmentType): ApartmentSummary {
  return {
    id: apt.id,
    floor: apt.floor,
    rooms: type.rooms,
    area: type.area,
    price: apt.price,
    currency: project.project.currency,
    status: apt.status,
  };
}

export function notifyHost(type: string, payload: Record<string, unknown> = {}): void {
  if (!isEmbedded) return;
  window.parent.postMessage({ source: 're3d', type, ...payload }, '*');
}

/** Calls `open` when the host page asks to open an apartment's card. */
export function listenToHost(open: (id: string) => void): void {
  if (!isEmbedded) return;
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== window.parent) return;
    const d: unknown = e.data;
    if (typeof d !== 'object' || d === null) return;
    const msg = d as { source?: unknown; type?: unknown; id?: unknown };
    if (msg.source === 're3d-host' && msg.type === 'openApartment' && typeof msg.id === 'string') {
      open(msg.id);
    }
  });
}

/**
 * The inquiry e-mail for one apartment, with ways to send it. mailto: only works if the
 * buyer's device has a mail app set up (often not the case on Windows PCs), so web
 * compose links (Gmail, Outlook.com) and copy-to-clipboard are offered as well.
 */
export interface InquiryMail {
  email: string;
  subject: string;
  body: string;
  mailto: string;
  gmail: string;
  outlook: string;
}

/** Null if the project has no contact e-mail. */
export function inquiryMail(project: Project, s: ApartmentSummary): InquiryMail | null {
  const email = project.project.contact?.email;
  if (!email) return null;
  const subject = `Müraciət: Mənzil ${s.id} — ${project.project.name}`;
  const body = [
    'Salam,',
    '',
    `${project.project.name} layihəsində bu mənzillə maraqlanıram:`,
    '',
    `Mənzil: ${s.id}`,
    `Mərtəbə: ${s.floor}`,
    `Otaq sayı: ${s.rooms}`,
    `Sahə: ${formatNumber(s.area)} m²`,
    `Qiymət: ${formatNumber(s.price, 0)} ${s.currency}`,
    '',
    'Adım:',
    'Telefon:',
  ].join('\r\n');
  const to = encodeURIComponent(email);
  const su = encodeURIComponent(subject);
  const bo = encodeURIComponent(body);
  return {
    email,
    subject,
    body,
    mailto: `mailto:${email}?subject=${su}&body=${bo}`,
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${su}&body=${bo}`,
    outlook: `https://outlook.live.com/mail/0/deeplink/compose?to=${to}&subject=${su}&body=${bo}`,
  };
}

/** Icon + text; on narrow screens CSS hides the text, so aria-label carries it. */
export function setToolLabel(btn: HTMLButtonElement, icon: string, text: string): void {
  const label = document.createElement('span');
  label.className = 'toolbtn-label';
  label.textContent = text;
  btn.replaceChildren(`${icon} `, label);
  btn.setAttribute('aria-label', text);
  btn.title = text;
}

/** Fullscreen toggle; null where the browser (or the iframe's `allow`) does not permit it. */
export function createFullscreenButton(container: HTMLElement): HTMLButtonElement | null {
  if (!document.fullscreenEnabled) return null;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'toolbtn';
  const render = (): void => {
    const on = document.fullscreenElement !== null;
    setToolLabel(btn, on ? '✕' : '⛶', on ? 'Tam ekrandan çıx' : 'Tam ekran');
  };
  btn.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void container.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', render);
  render();
  return btn;
}
