import { getApartmentType, type Apartment, type Project } from '../types';
import { STATUS_LABELS, statusCss } from '../scene/status';
import { formatNumber } from './format';
import { renderPlan } from './plan';
import type { InquiryMail } from '../embed';

export interface Panel {
  open(apt: Apartment): void;
  close(): void;
  readonly openId: string | null;
}

export interface PanelOptions {
  onClose(): void;
  /** Called when the card opens. */
  onOpen(apt: Apartment): void;
  /** The inquiry e-mail, or null (no contact e-mail) to show a plain button. */
  inquiryMail(apt: Apartment): InquiryMail | null;
  /** Called when "Müraciət et" is pressed; may return a short message to show under it. */
  onInquiry(apt: Apartment): string | void;
  /** Starts the interior tour; the button is shown only for types with an interior. */
  onTour(apt: Apartment): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Copies text; the button briefly shows whether it worked. */
function copyButton(label: string, text: string): HTMLButtonElement {
  const btn = el('button', 'alt-btn', label);
  btn.type = 'button';
  btn.addEventListener('click', () => {
    const done = (msg: string): void => {
      btn.textContent = msg;
      setTimeout(() => (btn.textContent = label), 2000);
    };
    // The clipboard can be refused (old browser, or an iframe without clipboard-write).
    if (!navigator.clipboard) {
      done('Kopyalanmadı');
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => done('Kopyalandı ✓'),
      () => done('Kopyalanmadı'),
    );
  });
  return btn;
}

/** Shown after "Müraciət et": ways to send the inquiry that do not need a mail app. */
function inquiryAlternatives(mail: InquiryMail): HTMLElement {
  const box = el('div', 'panel-alt');
  box.hidden = true;

  const web = el('div', 'alt-row');
  for (const [label, href] of [
    ['Gmail-də yaz', mail.gmail],
    ['Outlook-da yaz', mail.outlook],
  ] as const) {
    const a = el('a', 'alt-btn', label);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    web.append(a);
  }

  const address = el('div', 'alt-row');
  address.append(
    el('span', 'alt-email', mail.email),
    copyButton('Ünvanı kopyala', mail.email),
  );

  box.append(
    el('p', 'alt-title', 'E-poçt proqramı açılmadısa, belə göndərin:'),
    web,
    address,
    copyButton('Məktubun mətnini kopyala', `${mail.subject}\n\n${mail.body.replace(/\r\n/g, '\n')}`),
  );
  return box;
}

/** Apartment card: plan, key figures and the inquiry button. Side panel on desktop, bottom sheet on phones. */
export function createPanel(container: HTMLElement, project: Project, opts: PanelOptions): Panel {
  const root = el('aside', 'panel');
  root.setAttribute('aria-hidden', 'true');
  container.appendChild(root);
  const currency = project.project.currency;
  let openId: string | null = null;

  const money = (n: number): string => `${formatNumber(n, 0)} ${currency}`;

  const close = (): void => {
    if (!openId) return;
    openId = null;
    root.classList.remove('open');
    root.setAttribute('aria-hidden', 'true');
    opts.onClose();
  };

  const open = (apt: Apartment): void => {
    const type = getApartmentType(project, apt.type);

    const header = el('header', 'panel-header');
    const title = el('h2', undefined, `Mənzil ${apt.id}`);
    const closeBtn = el('button', 'panel-close', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Bağla');
    closeBtn.addEventListener('click', close);
    header.append(title, closeBtn);

    const status = el('div', 'panel-status');
    const dot = el('span', 'dot');
    dot.style.background = statusCss(apt.status);
    status.append(dot, STATUS_LABELS[apt.status]);

    const plan = el('div', 'panel-plan');
    plan.appendChild(renderPlan(type));

    const facts = el('dl', 'panel-facts');
    const rows: [string, string][] = [
      ['Mərtəbə', String(apt.floor)],
      ['Otaq sayı', String(type.rooms)],
      ['Sahə', `${formatNumber(type.area)} m²`],
      ['Balkon', `${formatNumber(type.balconyArea)} m²`],
      ['Qiymət', money(apt.price)],
      ['1 m² qiyməti', money(apt.price / type.area)],
    ];
    for (const [k, v] of rows) facts.append(el('dt', undefined, k), el('dd', undefined, v));

    const footer = el('div', 'panel-footer');
    if (type.interior) {
      const tourBtn = el('button', 'panel-tour', 'İçəriyə bax');
      tourBtn.type = 'button';
      tourBtn.addEventListener('click', () => opts.onTour(apt));
      footer.append(tourBtn);
    }
    if (apt.status === 'sold') {
      footer.append(el('p', 'panel-sold', 'Bu mənzil artıq satılıb.'));
    } else {
      const mail = opts.inquiryMail(apt);
      if (mail) {
        // mailto: opens the buyer's mail app, if one is set up. Many PCs have none and then
        // nothing visible happens, so the click also reveals web-mail and copy options.
        const link = el('a', 'panel-inquiry', 'Müraciət et');
        link.href = mail.mailto;
        const alt = inquiryAlternatives(mail);
        link.addEventListener('click', () => {
          opts.onInquiry(apt);
          alt.hidden = false;
          alt.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
        footer.append(link, alt);
      } else {
        // No e-mail in the project: the host page is notified and handles the inquiry.
        const btn = el('button', 'panel-inquiry', 'Müraciət et');
        btn.type = 'button';
        const note = el('p', 'panel-note');
        btn.addEventListener('click', () => {
          note.textContent = opts.onInquiry(apt) ?? '';
        });
        footer.append(btn, note);
      }
    }

    root.replaceChildren(header, status, plan, facts, footer);
    root.scrollTop = 0;
    root.classList.add('open');
    root.setAttribute('aria-hidden', 'false');
    openId = apt.id;
    opts.onOpen(apt);
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return {
    open,
    close,
    get openId() {
      return openId;
    },
  };
}
