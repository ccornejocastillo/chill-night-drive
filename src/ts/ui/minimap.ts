import { MINIMAP } from '../config';
import type { Route } from '../route/route';
import { type CityData, ELEVATED, type Flat } from '../types';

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
 * The minimap (docs/design.md §5.6): a round map in the lower right corner, like in a video game.
 * The streets around the car turn around it (heading up), the route is in yellow; under the circle,
 * the district and the current street name, and on its rim the speed limit and the compass points N, E, S and W.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly streetEl: HTMLElement;
  private readonly nameEl: HTMLElement;
  private readonly areaEl: HTMLElement;
  /** Districts with their bounding boxes, to find the one the car is in. */
  private readonly districts: { name: string; flat: Flat; box: [number, number, number, number] }[] = [];
  private lastArea = '';
  private readonly limitEl: HTMLElement;
  private readonly parks = new Path2D();
  private readonly water = new Path2D();
  /** Roads batched by stroke width (rounded to 1 m), minor and main apart. */
  private readonly roads: { width: number; main: boolean; over: boolean; path: Path2D }[] = [];
  private readonly rivers: { width: number; path: Path2D }[] = [];
  private routePath = new Path2D();
  private route: Route | null = null;
  /** Canvas pixels per CSS pixel. */
  private density = 1;
  /** The map's diameter, CSS pixels. */
  private size = 1;
  private lastDraw = -Infinity;
  private lastName = '';
  private lastLimit = -1;
  /** The compass letters and the world direction (east, south) each stands for. */
  private readonly compass: [HTMLElement, number, number][] = [];

  constructor(
    private readonly el: HTMLElement,
    city: CityData,
  ) {
    const q = <T extends Element>(sel: string) => {
      const found = el.querySelector<T>(sel);
      if (!found) throw new Error(`minimap: ${sel} not found`);
      return found;
    };
    this.canvas = q<HTMLCanvasElement>('canvas');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('minimap: no 2D context');
    this.ctx = ctx;
    this.streetEl = q('.street');
    this.nameEl = q('.street .name');
    this.areaEl = q('.street .area');
    for (const [name, flat] of city.districts ?? []) {
      let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i + 1 < flat.length; i += 2) {
        x0 = Math.min(x0, flat[i]);
        x1 = Math.max(x1, flat[i]);
        z0 = Math.min(z0, flat[i + 1]);
        z1 = Math.max(z1, flat[i + 1]);
      }
      this.districts.push({ name, flat, box: [x0, z0, x1, z1] });
    }
    this.limitEl = q('.limit');
    const map = q('.map');
    for (const [letter, ex, ez] of [
      ['N', 0, -1],
      ['E', 1, 0],
      ['S', 0, 1],
      ['W', -1, 0],
    ] as [string, number, number][]) {
      const el = document.createElement('span');
      el.className = letter === 'N' ? 'point north' : 'point';
      el.textContent = letter;
      el.setAttribute('aria-hidden', 'true');
      // under the speed-limit sign, which also sits on the rim
      map.insertBefore(el, this.limitEl);
      this.compass.push([el, ex, ez]);
    }

    for (const [, flat] of city.parks) pathOf(flat, true, this.parks);
    for (const flat of city.water) pathOf(flat, true, this.water);
    for (const [width, flat] of city.rivers) this.rivers.push({ width, path: pathOf(flat) });
    const batches = new Map<string, { width: number; main: boolean; over: boolean; path: Path2D }>();
    for (const [width, flat, , , , main, , deck] of city.roads) {
      const w = Math.round(width);
      const over = deck === ELEVATED;
      const key = `${w}:${main}:${over}`;
      let b = batches.get(key);
      if (!b) batches.set(key, (b = { width: w, main: main === 1, over, path: new Path2D() }));
      pathOf(flat, false, b.path);
    }
    // narrow roads first, so wide avenues are drawn on top; elevated roads over everything
    this.roads = [...batches.values()].sort((a, b) => Number(a.over) - Number(b.over) || a.width - b.width);
    this.el.hidden = false;
    this.layout();
  }

  /** Sizes the canvas in device pixels for the map's CSS size, so it stays sharp; call after every resize. */
  layout() {
    this.size = this.canvas.clientWidth || 1;
    this.density = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(this.size * this.density));
    this.canvas.height = this.canvas.width;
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

  /** The district at (x, z), or '' outside every one (the countryside, the woods). */
  private areaAt(x: number, z: number): string {
    for (const d of this.districts) {
      const [x0, z0, x1, z1] = d.box;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      let inside = false;
      const f = d.flat;
      for (let i = 0, j = f.length - 2; i + 1 < f.length; j = i, i += 2)
        if (f[i + 1] > z !== f[j + 1] > z && x < ((f[j] - f[i]) * (z - f[i + 1])) / (f[j + 1] - f[i + 1]) + f[i]) inside = !inside;
      if (inside) return d.name;
    }
    return '';
  }

  private show(now: number, x: number, z: number, heading: number, name: string, limit: number) {
    if (name !== this.lastName) {
      this.lastName = name;
      this.nameEl.textContent = name;
    }
    const lim = Math.round(limit);
    if (lim !== this.lastLimit) {
      this.lastLimit = lim;
      this.limitEl.textContent = String(lim);
      this.limitEl.setAttribute('aria-label', `Speed limit ${lim} km/h`);
    }
    if (now - this.lastDraw < MINIMAP.redrawMs) return;
    this.lastDraw = now;
    const area = this.areaAt(x, z);
    if (area !== this.lastArea) {
      this.lastArea = area;
      this.areaEl.textContent = area;
    }
    this.streetEl.classList.toggle('empty', !this.lastName && !area);
    this.draw(x, z, heading);
  }

  /** The map, heading up: the car sits in the middle and the city turns around it. */
  private draw(x: number, z: number, heading: number) {
    const { ctx, canvas } = this;
    const c = MINIMAP.colors;
    const W = canvas.width;
    const d = this.density;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    // round: everything is clipped to the circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
    ctx.clip();
    const bg = ctx.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
    bg.addColorStop(0, c.bgCenter);
    bg.addColorStop(1, c.bgEdge);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, W);

    // world (meters) → canvas: around the car, heading pointing up; the map shows `radius` meters
    const k = W / 2 / MINIMAP.radius;
    ctx.setTransform(1, 0, 0, 1, W / 2, W / 2);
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
    // keep thin streets readable: at least ~2 CSS pixels wide
    const minW = (2 * d) / k;
    for (const r of this.roads) {
      ctx.strokeStyle = r.main ? c.mainRoad : c.road;
      ctx.lineWidth = Math.max(minW, r.width * 0.8);
      ctx.stroke(r.path);
    }
    ctx.strokeStyle = c.route;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = (3.5 * d) / k;
    ctx.stroke(this.routePath);
    ctx.globalAlpha = 1;
    ctx.restore();

    // the car: a white arrow in the middle
    ctx.setTransform(d, 0, 0, d, W / 2, W / 2);
    ctx.fillStyle = c.car;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 5.5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5.5, 5.5);
    ctx.closePath();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 3 * d;
    ctx.fill();
    ctx.shadowBlur = 0;
    this.placeCompass(heading);
  }

  /**
   * N, E, S and W on the rim, where those directions lie on the turning map (north is −z), so the
   * player knows which way the city lies. They are elements over the map's edge, not on the canvas,
   * so they can sit on the ring itself.
   */
  private placeCompass(heading: number) {
    const t = -(heading + Math.PI / 2);
    const r = this.size / 2;
    for (const [el, ex, ez] of this.compass) {
      const x = (ex * Math.cos(t) - ez * Math.sin(t)) * r;
      const y = (ex * Math.sin(t) + ez * Math.cos(t)) * r;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
}
