import { BIGMAP } from '../config';
import { type CityData, ELEVATED, type Place } from '../types';

// The big map (docs/design.md §5.7): the whole city, north up, with its districts, coves and
// landmarks named and the car on it. Click a name, or any street, to travel there (fast travel).

/** A point on a street to travel to, with the street's direction there. */
export interface Stop {
  x: number;
  z: number;
  heading: number;
}

/**
 * The point on a street nearest to (x, z), within `reach` meters, with the street's heading; only
 * main roads when `mainOnly` (the autopilot drives those). Null if there is none that close.
 */
export function nearestStreet(city: Pick<CityData, 'roads'>, x: number, z: number, mainOnly: boolean, reach: number): Stop | null {
  let best: Stop | null = null;
  let bestD = reach;
  for (const [, f, , , , main, , deck] of city.roads) {
    // never onto an elevated road: the car would land under it, on the street below
    if ((mainOnly && !main) || deck === ELEVATED) continue;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [ax, az, bx, bz] = [f[i], f[i + 1], f[i + 2], f[i + 3]];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const px = ax + dx * t;
      const pz = az + dz * t;
      const d = Math.hypot(px - x, pz - z);
      if (d < bestD) {
        bestD = d;
        best = { x: px, z: pz, heading: Math.atan2(dz, dx) };
      }
    }
  }
  return best;
}

export class BigMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly hint: HTMLElement;
  private readonly places: Place[];
  /** World bounds shown, and the current world → screen mapping (CSS pixels). */
  private readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  private scale = 1;
  private ox = 0;
  private oz = 0;
  private car = { x: 0, z: 0, heading: 0 };
  private mainOnly = false;
  private hover: Place | null = null;
  /** Called with where to travel; the map closes. */
  onTravel: (stop: Stop) => void = () => {};
  /** Called when the map closes (by travel or not). */
  onClose: () => void = () => {};

  constructor(
    private readonly el: HTMLElement,
    private readonly city: CityData,
  ) {
    const canvas = el.querySelector('canvas');
    const hint = el.querySelector<HTMLElement>('.hint');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !hint || !ctx) throw new Error('bigmap: canvas or hint missing');
    this.canvas = canvas;
    this.ctx = ctx;
    this.hint = hint;
    this.places = city.places ?? [];
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [, f] of city.roads)
      for (let i = 0; i + 1 < f.length; i += 2) {
        minX = Math.min(minX, f[i]);
        maxX = Math.max(maxX, f[i]);
        minZ = Math.min(minZ, f[i + 1]);
        maxZ = Math.max(maxZ, f[i + 1]);
      }
    const m = BIGMAP.margin;
    this.bounds = { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m };
    canvas.addEventListener('pointermove', (e) => {
      this.hover = this.placeAt(e.offsetX, e.offsetY);
      this.draw();
    });
    canvas.addEventListener('click', (e) => this.pick(e.offsetX, e.offsetY));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'n') {
        e.preventDefault();
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  /** Opens the map with the car at (x, z, heading); `mainOnly` when the autopilot drives (Relaxed). */
  open(car: { x: number; z: number; heading: number }, mainOnly: boolean) {
    this.car = car;
    this.mainOnly = mainOnly;
    this.hover = null;
    this.el.hidden = false;
    this.layout();
    this.say('Click a place or a street to travel there · N or Esc to close');
    this.canvas.focus();
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.onClose();
  }

  private say(text: string) {
    this.hint.textContent = text;
  }

  /** Fits the city into the window, north up. */
  private layout() {
    const w = innerWidth;
    const h = innerHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const b = this.bounds;
    const pad = BIGMAP.padding;
    this.scale = Math.min((w - 2 * pad) / (b.maxX - b.minX), (h - 2 * pad - 30) / (b.maxZ - b.minZ));
    this.ox = (w - (b.maxX - b.minX) * this.scale) / 2 - b.minX * this.scale;
    this.oz = (h - (b.maxZ - b.minZ) * this.scale) / 2 - b.minZ * this.scale;
    this.draw();
  }

  private sx = (x: number) => x * this.scale + this.ox;
  private sz = (z: number) => z * this.scale + this.oz;

  private path(f: number[], close: boolean) {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i + 1 < f.length; i += 2) {
      if (i === 0) ctx.moveTo(this.sx(f[i]), this.sz(f[i + 1]));
      else ctx.lineTo(this.sx(f[i]), this.sz(f[i + 1]));
    }
    if (close) ctx.closePath();
  }

  private subpath(f: number[]) {
    for (let i = 0; i + 1 < f.length; i += 2) {
      if (i === 0) this.ctx.moveTo(this.sx(f[i]), this.sz(f[i + 1]));
      else this.ctx.lineTo(this.sx(f[i]), this.sz(f[i + 1]));
    }
    this.ctx.closePath();
  }

  private draw() {
    const { ctx, city } = this;
    const c = BIGMAP.colors;
    // the sea all round, the land on it (a city without its outline: land everywhere, its water on it)
    const land = city.land ?? [];
    ctx.fillStyle = land.length ? c.water : c.land;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    ctx.fillStyle = c.land;
    for (const f of land) {
      this.path(f, true);
      ctx.fill();
    }
    // the water on top (the lakes; the sea's pieces too), as one path so they leave no seams
    ctx.fillStyle = c.water;
    ctx.beginPath();
    for (const f of city.water) this.subpath(f);
    ctx.fill();
    ctx.fillStyle = c.park;
    for (const [, f] of city.parks) {
      this.path(f, true);
      ctx.fill();
    }
    ctx.fillStyle = c.beach;
    for (const f of city.beach) {
      this.path(f, true);
      ctx.fill();
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    // streets, then main roads, then elevated roads over both
    for (const pass of [0, 1, 2])
      for (const [w, f, , , , m, , deck] of city.roads) {
        const main = Boolean(m);
        if ((deck === ELEVATED ? 2 : Number(main)) !== pass) continue;
        ctx.strokeStyle = main ? c.main : c.street;
        ctx.lineWidth = Math.max(main ? 1.6 : 0.7, w * this.scale);
        this.path(f, false);
        ctx.stroke();
      }
    ctx.strokeStyle = c.pier;
    for (const [w, f, bridge] of city.foot) {
      if (!bridge) continue;
      ctx.lineWidth = Math.max(1.5, w * this.scale);
      this.path(f, false);
      ctx.stroke();
    }
    // names
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of this.places) {
      const [name, x, z, kind] = p;
      if (kind === 'beach') continue;
      const hot = p === this.hover;
      const px = this.sx(x);
      const pz = this.sz(z);
      if (kind === 'cove') {
        ctx.fillStyle = c.cove;
        ctx.beginPath();
        ctx.arc(px, pz, hot ? 6 : 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = `${kind === 'district' ? 700 : 600} ${hot ? 15 : 12}px "Space Grotesk", sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.halo;
      const ty = kind === 'cove' ? pz - 13 : pz;
      ctx.strokeText(name, px, ty);
      ctx.fillStyle = hot ? c.hover : kind === 'cove' ? c.cove : kind === 'landmark' ? c.landmark : c.label;
      ctx.fillText(name, px, ty);
    }
    // the car: an arrow pointing where it goes
    const { x, z, heading } = this.car;
    ctx.save();
    ctx.translate(this.sx(x), this.sz(z));
    ctx.rotate(heading + Math.PI / 2);
    ctx.fillStyle = c.car;
    ctx.strokeStyle = c.halo;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  /** The named place whose label is under (px, pz), if any. */
  private placeAt(px: number, pz: number): Place | null {
    let best: Place | null = null;
    let bestD = BIGMAP.pickRadius;
    for (const p of this.places) {
      if (p[3] === 'beach') continue;
      const d = Math.hypot(this.sx(p[1]) - px, this.sz(p[2]) - (p[3] === 'cove' ? pz + 6 : pz));
      if (d < bestD) [best, bestD] = [p, d];
    }
    return best;
  }

  /** Travels to the place under the pointer, or to the street nearest to the point clicked. */
  private pick(px: number, pz: number) {
    const place = this.placeAt(px, pz);
    const x = place ? place[1] : (px - this.ox) / this.scale;
    const z = place ? place[2] : (pz - this.oz) / this.scale;
    // a place may lie off the streets (a pier's end, a park): look farther for its street
    const stop = nearestStreet(this.city, x, z, this.mainOnly, place ? BIGMAP.placeReach : BIGMAP.clickReach);
    if (!stop) {
      this.say(this.mainOnly ? 'No main road there · in Drive mode any street will do' : 'No street there');
      return;
    }
    this.close();
    this.onTravel(stop);
  }
}
