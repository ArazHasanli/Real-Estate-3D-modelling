/**
 * Bottom bar during the interior tour: "Ümumi görünüş" (overview) plus one chip per room.
 * Index -1 means the overview.
 */
export interface TourNav {
  show(rooms: string[]): void;
  hide(): void;
  setActive(index: number): void;
}

export function createTourNav(container: HTMLElement, onSelect: (index: number) => void): TourNav {
  const bar = document.createElement('nav');
  bar.className = 'tournav';
  bar.setAttribute('aria-label', 'Otaqlar');
  bar.hidden = true;
  container.appendChild(bar);
  let buttons: HTMLButtonElement[] = [];

  const setActive = (index: number): void => {
    buttons.forEach((b, i) => {
      const on = i - 1 === index;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  };

  return {
    show(rooms) {
      buttons = ['Ümumi görünüş', ...rooms].map((label, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('click', () => onSelect(i - 1));
        return b;
      });
      bar.replaceChildren(...buttons);
      bar.hidden = false;
    },
    hide() {
      bar.hidden = true;
    },
    setActive,
  };
}
