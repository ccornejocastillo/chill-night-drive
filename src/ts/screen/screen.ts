import { SCREEN } from '../config';
import type { Route } from '../route/route';
import type { CityData, Flat } from '../types';

/** Polyline (or closed polygon) of a flat coordinate list, in meters. */
function pathOf(flat: Flat, close = false, into = new Path2D()): Path2D {
  for (let i = 0; i + 1 < flat.length; i += 2) {
    if (i === 0) into.moveTo(flat[i], flat[i + 1]);
    else into.lineTo(flat[i], flat[i + 1]);
  }
  if (close) into.closePath();
  return into;
}

/**
 * The car touchscreen (docs/design.md §5.6): HTML laid over the screen painted in the cockpit.
 * The Map tab shows the streets around the car (heading up), the route in yellow, the current
 * street name and the speed limit; the Music tab holds the YouTube player (see music.ts).
 * The New route button sits in the tab bar.
 */
export class CarScreen {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly streetEl: HTMLElement;
  private readonly limitEl: HTMLElement;
  private readonly parks = new Path2D();
  private readonly water = new Path2D();
  /** Roads batched by stroke width (rounded to 1 m), minor and main apart. */
  private readonly roads: { width: number; main: boolean; path: Path2D }[] = [];
  private readonly rivers: { width: number; path: Path2D }[] = [];
  private routePath = new Path2D();
  private route: Route | null = null;
  /** Canvas pixels per screen unit (screen scale × device pixel ratio). */
  private density = 1;
  private lastDraw = -Infinity;
  private mapVisible = true;
  private lastName = '';
  private lastLimit = -1;

  constructor(
    private readonly el: HTMLElement,
    city: CityData,
  ) {
    const q = <T extends Element>(sel: string) => {
      const found = el.querySelector<T>(sel);
      if (!found) throw new Error(`screen: ${sel} not found`);
      return found;
    };
    this.canvas = q<HTMLCanvasElement>('canvas');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('screen: no 2D context');
    this.ctx = ctx;
    this.streetEl = q('.street');
    this.limitEl = q('.limit');

    for (const [, flat] of city.parks) pathOf(flat, true, this.parks);
    for (const flat of city.water) pathOf(flat, true, this.water);
    for (const [width, flat] of city.rivers) this.rivers.push({ width, path: pathOf(flat) });
    const batches = new Map<string, { width: number; main: boolean; path: Path2D }>();
    for (const [width, flat, , , , main] of city.roads) {
      const w = Math.round(width);
      const key = `${w}:${main}`;
      let b = batches.get(key);
      if (!b) batches.set(key, (b = { width: w, main: main === 1, path: new Path2D() }));
      pathOf(flat, false, b.path);
    }
    // narrow roads first, so wide avenues are drawn on top
    this.roads = [...batches.values()].sort((a, b) => a.width - b.width);
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('[data-tab]')];
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => this.showTab(tab.dataset.tab ?? 'map'));
      // tabs pattern: left and right arrows move between tabs
      tab.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        this.showTab(next.dataset.tab ?? 'map');
        next.focus();
      });
    });
    this.el.hidden = false;
  }

  /** Switches between the Map and Music tabs. */
  showTab(name: string) {
    for (const tab of this.el.querySelectorAll<HTMLElement>('[data-tab]')) {
      tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
      // only the selected tab is in the Tab order; arrows reach the other one
      tab.tabIndex = tab.dataset.tab === name ? 0 : -1;
    }
    for (const pane of this.el.querySelectorAll<HTMLElement>('[data-pane]')) pane.hidden = pane.dataset.pane !== name;
    this.mapVisible = name === 'map';
    this.lastDraw = -Infinity;
  }

  /** Places the screen over the painted one. `frame` is its client rect; call after every resize. */
  layout(frame: DOMRect) {
    const { width } = SCREEN.frame;
    const k = frame.width / width;
    Object.assign(this.el.style, { left: `${frame.left}px`, top: `${frame.top}px`, transform: `scale(${k})` });
    // size the map canvas in device pixels, so it stays sharp at any scale
    this.density = k * (window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(SCREEN.map.width * this.density));
    this.canvas.height = Math.max(1, Math.round(SCREEN.map.height * this.density));
    this.lastDraw = -Infinity;
  }

  /** Redraws the map around the car on a route (Relaxed mode): throttled, with the route in yellow. */
  update(now: number, route: Route, s: number, limit: number) {
    if (route !== this.route) {
      this.route = route;
      const flat: Flat = [];
      for (const p of route.points) flat.push(p.x, p.y);
      this.routePath = pathOf(flat);
    }
    const p = route.at(s);
    this.show(now, p.x, p.y, route.heading(s), route.nameAt(s), limit);
  }

  /** Redraws the map around a car with no route (Drive mode). */
  updateFree(now: number, x: number, z: number, heading: number, name: string, limit: number) {
    if (this.route) {
      this.route = null;
      this.routePath = new Path2D();
    }
    this.show(now, x, z, heading, name, limit);
  }

  private show(now: number, x: number, z: number, heading: number, name: string, limit: number) {
    if (name !== this.lastName) {
      this.lastName = name;
      this.streetEl.textContent = name;
    }
    const lim = Math.round(limit);
    if (lim !== this.lastLimit) {
      this.lastLimit = lim;
      this.limitEl.textContent = String(lim);
      this.limitEl.setAttribute('aria-label', `Speed limit ${lim} km/h`);
    }
    if (!this.mapVisible || now - this.lastDraw < SCREEN.redrawMs) return;
    this.lastDraw = now;
    this.draw(x, z, heading);
  }

  /** The map, heading up: the car sits low in the middle and the city turns around it. */
  private draw(x: number, z: number, heading: number) {
    const { ctx, canvas } = this;
    const c = SCREEN.colors;
    const W = canvas.width;
    const H = canvas.height;
    const d = this.density;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, c.bgTop);
    bg.addColorStop(1, c.bgBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // world (meters) → canvas: around the car, heading pointing up
    const k = SCREEN.scale * d;
    ctx.setTransform(1, 0, 0, 1, W / 2, H * SCREEN.carY);
    ctx.rotate(-(heading + Math.PI / 2));
    ctx.scale(k, k);
    ctx.translate(-x, -z);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = c.park;
    ctx.fill(this.parks);
    ctx.fillStyle = c.water;
    ctx.fill(this.water);
    ctx.strokeStyle = c.water;
    for (const r of this.rivers) {
      ctx.lineWidth = r.width;
      ctx.stroke(r.path);
    }
    // keep thin streets readable: at least ~2 screen units wide
    const minW = 2 / SCREEN.scale;
    for (const r of this.roads) {
      ctx.strokeStyle = r.main ? c.mainRoad : c.road;
      ctx.lineWidth = Math.max(minW, r.width * 0.8);
      ctx.stroke(r.path);
    }
    ctx.strokeStyle = c.route;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 3.2 / SCREEN.scale;
    ctx.stroke(this.routePath);
    ctx.globalAlpha = 1;

    // the car: a white arrow
    ctx.setTransform(d, 0, 0, d, W / 2, H * SCREEN.carY);
    ctx.fillStyle = c.car;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4.5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 3 * d;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}
