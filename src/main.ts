import './styles.css';
import {
  APARTMENT_STATUSES,
  getApartmentType,
  validateProject,
  type Apartment,
  type Project,
} from './types';
import { createScene, enableShadows, startLoop, type SceneContext } from './scene/setup';
import { buildBuilding, type BuildingMeshes } from './scene/building';
import {
  applyStatusColors,
  createPicker,
  setStatusNight,
  STATUS_LABELS,
  statusCss,
} from './scene/status';
import { createTooltip } from './ui/tooltip';
import { createPanel } from './ui/panel';
import { createTour } from './scene/tour';
import { buildContext } from './scene/context';
import { createTourNav } from './ui/tourNav';
import {
  createFullscreenButton,
  inquiryMail,
  isEmbedded,
  listenToHost,
  notifyHost,
  readParams,
  setToolLabel,
  summarize,
  type ApartmentSummary,
} from './embed';

async function loadProject(file: string): Promise<Project> {
  // BASE_URL is './' (see vite.config.ts), so this also works from a sub-path or an iframe.
  const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!res.ok) throw new Error(`${file} yüklənmədi (${res.status})`);
  return validateProject(await res.json());
}

/** Top-right buttons: fullscreen (where allowed) and day/night. */
function addToolbar(ctx: SceneContext): void {
  const container = ctx.renderer.domElement.parentElement ?? document.body;
  const bar = document.createElement('div');
  bar.className = 'toolbar';
  const fullscreen = createFullscreenButton(container);
  if (fullscreen) bar.appendChild(fullscreen);
  bar.appendChild(dayNightButton(ctx));
  container.appendChild(bar);
}

function dayNightButton(ctx: SceneContext): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'toolbtn';
  const render = (): void => {
    // The label says what the button switches to.
    if (ctx.night) setToolLabel(btn, '☀', 'Gündüz');
    else setToolLabel(btn, '☾', 'Gecə');
  };
  btn.addEventListener('click', () => {
    ctx.setNight(!ctx.night);
    render();
  });
  render();
  return btn;
}

/** Project name plus a colour legend with counts per status. */
function showHud(project: Project): void {
  const hud = document.getElementById('hud');
  if (!hud) return;
  const title = document.createElement('strong');
  title.textContent = project.project.name;
  const legend = document.createElement('ul');
  legend.className = 'legend';
  for (const s of APARTMENT_STATUSES) {
    const n = project.apartments.filter((a) => a.status === s).length;
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = statusCss(s);
    li.append(dot, `${STATUS_LABELS[s]} · ${n}`);
    legend.appendChild(li);
  }
  hud.replaceChildren(title, legend);
}

/**
 * Mouse: hover highlights the apartment and shows the tooltip; a click opens its card.
 * Touch: a tap (not a drag) opens the card. Clicking or tapping empty space closes it.
 */
function wireInteraction(
  project: Project,
  ctx: SceneContext,
  building: BuildingMeshes,
): { openApartment(id: string): void } {
  const canvas = ctx.renderer.domElement;
  const container = canvas.parentElement ?? document.body;
  const status = applyStatusColors(building.apartmentPanels, project.apartments);
  const pick = createPicker(ctx.camera, canvas, building.apartmentPanels, building.occluders);
  const tooltip = createTooltip(container);
  const byId = new Map(project.apartments.map((a) => [a.id, a]));
  const aptAt = (x: number, y: number): Apartment | undefined => {
    const id = pick(x, y);
    return id ? byId.get(id) : undefined;
  };

  // Interior view: the building, its hover/click and the HUD are switched off while it is shown.
  const nav = createTourNav(container, (index) => {
    if (index < 0) void tour.overview();
    else void tour.goTo(index);
  });
  const tour = createTour(ctx, project, building.group, (state) =>
    nav.setActive(state.mode === 'room' ? state.index : -1),
  );
  const hud = document.getElementById('hud');
  const tourbar = document.createElement('div');
  tourbar.className = 'tourbar';
  tourbar.hidden = true;
  const tourTitle = document.createElement('span');
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.textContent = '← Binaya qayıt';
  tourbar.append(tourTitle, backBtn);
  container.appendChild(tourbar);
  let inInterior = false;

  const exitTour = (): void => {
    void tour.exit();
    inInterior = false;
    tourbar.hidden = true;
    nav.hide();
    canvas.style.cursor = '';
    if (hud) hud.hidden = false;
  };
  backBtn.addEventListener('click', exitTour);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && inInterior) exitTour();
  });

  const startTour = (apt: Apartment): void => {
    inInterior = true;
    panel.close();
    clear();
    if (hud) hud.hidden = true;
    tourTitle.textContent = `Mənzil ${apt.id} · yüklənir…`;
    tourbar.hidden = false;
    tour.enter(apt).then(
      () => {
        if (!inInterior) return;
        tourTitle.textContent = `Mənzil ${apt.id}`;
        nav.show(tour.rooms);
        nav.setActive(-1);
      },
      (err: unknown) => {
        console.error(err);
        if (inInterior) tourTitle.textContent = 'İnteryer yüklənmədi';
      },
    );
  };

  const summary = (apt: Apartment): ApartmentSummary =>
    summarize(project, apt, getApartmentType(project, apt.type));
  const panel = createPanel(container, project, {
    onClose: () => status.setSelected(null),
    onOpen: (apt) => notifyHost('apartmentSelected', { apartment: summary(apt) }),
    inquiryMail: (apt) => inquiryMail(project, summary(apt)),
    onInquiry: (apt) => {
      notifyHost('inquiry', { apartment: summary(apt) });
      // Only shown when the project has no e-mail (with an e-mail the panel shows options).
      return isEmbedded ? 'Müraciətiniz saytın sahibinə ötürüldü.' : 'Əlaqə ünvanı göstərilməyib.';
    },
    onTour: startTour,
  });

  const hover = (clientX: number, clientY: number): void => {
    if (inInterior) {
      canvas.style.cursor = tour.pick(clientX, clientY) !== null ? 'pointer' : '';
      return;
    }
    const apt = aptAt(clientX, clientY);
    status.setHover(apt?.id ?? null);
    canvas.style.cursor = apt ? 'pointer' : '';
    if (apt) tooltip.show(apt, getApartmentType(project, apt.type), clientX, clientY);
    else tooltip.hide();
  };
  const clear = (): void => {
    status.setHover(null);
    canvas.style.cursor = '';
    tooltip.hide();
  };
  const click = (clientX: number, clientY: number): void => {
    if (inInterior) {
      const index = tour.pick(clientX, clientY);
      if (index !== null) void tour.goTo(index);
      return;
    }
    const apt = aptAt(clientX, clientY);
    if (!apt) {
      panel.close();
      return;
    }
    tooltip.hide();
    status.setSelected(apt.id);
    panel.open(apt);
  };

  // Raycast at most once per frame on mouse move.
  let pending: PointerEvent | null = null;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.buttons !== 0) {
      clear(); // orbiting
      return;
    }
    if (!pending) requestAnimationFrame(() => {
      if (pending) hover(pending.clientX, pending.clientY);
      pending = null;
    });
    pending = e;
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') clear();
  });

  // Click / tap = pointer released close to where it went down (otherwise it was an orbit drag).
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || !e.isPrimary) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved < 8) click(e.clientX, e.clientY);
  });
  // Any orbit/zoom gesture hides the tooltip.
  ctx.controls.addEventListener('start', clear);

  return {
    /** Opens a card by id (deep link or host page). Leaves the interior first if needed. */
    openApartment(id) {
      const apt = byId.get(id);
      if (!apt) {
        console.warn(`Mənzil ${id} tapılmadı`);
        return;
      }
      if (inInterior) exitTour();
      status.setSelected(apt.id);
      panel.open(apt);
      ctx.invalidate();
    },
  };
}

async function main(): Promise<void> {
  const canvas = document.getElementById('scene');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('#scene canvas tapılmadı');

  const params = readParams();
  const project = await loadProject(params.projectFile);
  const ctx = createScene(canvas, project.building);
  const building = buildBuilding(project);
  ctx.scene.add(building.group);
  const context = buildContext(project.context);
  ctx.scene.add(context.group);
  // Neighbours in front of an apartment hide it from hover/click.
  building.occluders.push(...context.occluders);
  enableShadows(building.group);
  enableShadows(context.group);
  ctx.invalidate(true);
  ctx.onNightProgress = (k) => {
    setStatusNight(k);
    context.setNight(k);
  };
  addToolbar(ctx);
  const ui = wireInteraction(project, ctx, building);
  showHud(project);
  startLoop(ctx);

  if (params.apartment) ui.openApartment(params.apartment);
  listenToHost((id) => ui.openApartment(id));
  notifyHost('ready', { project: project.project.name });
}

main().catch((err: unknown) => {
  console.error(err);
  const hud = document.getElementById('hud');
  if (hud) {
    hud.classList.add('error');
    hud.textContent = `Xəta: ${err instanceof Error ? err.message : String(err)}`;
  }
});
