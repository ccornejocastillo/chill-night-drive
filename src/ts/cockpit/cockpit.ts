import { COCKPIT } from '../config';
import type { CabinLight } from './light';
import { MirrorLights } from './mirrors';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * The cockpit overlay (docs/design.md §5.5): an SVG with the illustrated car interior, laid exactly
 * over the 3D canvas. Its viewBox is the same 1376×768 frame the camera uses, so both crop alike.
 * The steering wheel turns with the road ahead, the gauge needles follow the speed, the mirrors
 * show lights receding behind the car, and the light of the street lamps sweeps over the cabin,
 * with the wheel's shadow moving across the dashboard.
 */
export class Cockpit {
  private readonly svg: SVGSVGElement;
  private readonly steerEl: SVGGElement;
  private readonly speedoEl: SVGElement;
  private overLimit = false;
  private readonly tachoEl: SVGElement;
  private readonly mirrors: MirrorLights[];
  private readonly sweepEl: SVGElement;
  private readonly shadowEl: SVGElement;
  private sweep = { x: COCKPIT.cabinLight.centerX, y: COCKPIT.cabinLight.topY, intensity: 0 };
  private steer = 0;
  private lastKmh = -1;

  constructor(
    private readonly el: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
  ) {
    const q = <T extends Element>(sel: string) => {
      const found = el.querySelector<T>(sel);
      if (!found) throw new Error(`cockpit: ${sel} not found`);
      return found;
    };
    this.svg = q<SVGSVGElement>('svg');
    this.steerEl = q<SVGGElement>('#steer');
    this.speedoEl = q<SVGElement>('#speedo');
    this.tachoEl = q<SVGElement>('#tacho');
    this.sweepEl = q<SVGElement>('#sweep');
    this.shadowEl = q<SVGElement>('#wheelShadow');
    this.mirrors = [
      new MirrorLights(q<SVGGElement>('#rvLights'), { ...COCKPIT.rearMirror, side: false }),
      new MirrorLights(q<SVGGElement>('#smLights'), { ...COCKPIT.sideMirror, side: true }),
    ];
  }

  /**
   * Matches the overlay to the canvas position and size. Call after every resize. The overlay
   * bleeds 2 px past the canvas on the left, right and bottom: with fractional device pixel ratios
   * (phones), the edge of the SVG can land mid-pixel and leave a 1 px seam where the 3D scene shows.
   */
  layout() {
    const r = this.canvas.getBoundingClientRect();
    const bleed = 2;
    Object.assign(this.el.style, {
      left: `${r.left - bleed}px`,
      top: `${r.top}px`,
      width: `${r.width + 2 * bleed}px`,
      height: `${r.height + bleed}px`,
    });
  }

  /** Client rect of a box given in cockpit-frame coordinates (1376×768), e.g. the painted screen. */
  frameRect(x: number, y: number, width: number, height: number): DOMRect {
    const m = this.svg.getScreenCTM();
    if (!m) return new DOMRect();
    const a = new DOMPoint(x, y).matrixTransform(m);
    const b = new DOMPoint(x + width, y + height).matrixTransform(m);
    return new DOMRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }

  /**
   * @param turn steering from the pilot (radians, positive = right)
   * @param kmh current speed
   * @param limitKmh speed limit; above it the speedometer needle turns amber
   * @param light the street light falling into the cabin now (cockpit/light.ts)
   */
  update(dt: number, turn: number, kmh: number, limitKmh = Infinity, light?: CabinLight) {
    if (light) this.light(dt, light);
    const over = kmh > limitKmh + 1;
    if (over !== this.overLimit) {
      this.overLimit = over;
      this.speedoEl.setAttribute('stroke', over ? COCKPIT.needleOverLimit : COCKPIT.needle);
    }
    const target = clamp(turn * COCKPIT.steerGain, -COCKPIT.maxSteer, COCKPIT.maxSteer);
    this.steer += (target - this.steer) * Math.min(1, dt * COCKPIT.steerSmoothing);
    // the wheel image turns as a circle; its parent group squashes it into the perspective ellipse
    this.steerEl.setAttribute('transform', `rotate(${((this.steer * 180) / Math.PI).toFixed(1)})`);
    for (const m of this.mirrors) m.update(dt, kmh / 3.6);
    if (Math.abs(kmh - this.lastKmh) > 0.2) {
      this.lastKmh = kmh;
      this.drawNeedles(kmh);
    }
  }

  /** Moves the cabin's light spot towards `light`, smoothly, so a lamp's light glides instead of jumping. */
  private light(dt: number, light: CabinLight) {
    const k = Math.min(1, dt * 8);
    const w = this.sweep;
    w.x += (light.x - w.x) * k;
    w.y += (light.y - w.y) * k;
    w.intensity += (light.intensity - w.intensity) * k;
    this.sweepEl.setAttribute('cx', w.x.toFixed(0));
    this.sweepEl.setAttribute('cy', w.y.toFixed(0));
    this.sweepEl.setAttribute('opacity', (w.intensity * COCKPIT.cabinLight.max).toFixed(3));
    // the wheel casts its shadow forward onto the dashboard once the lamp is overhead or behind,
    // and to the side away from it
    const sh = COCKPIT.wheelShadow;
    const behind = Math.max(0, Math.min(1, (w.y - sh.fromY) / 120));
    const dx = -(w.x - sh.x) * sh.shift;
    const dy = -(w.y - sh.fromY) * sh.shift;
    this.shadowEl.setAttribute('transform', `translate(${dx.toFixed(1)} ${dy.toFixed(1)})`);
    this.shadowEl.setAttribute('opacity', (w.intensity * behind * sh.opacity).toFixed(3));
  }

  /** Speedometer from 0 to 140 km/h; the tachometer climbs through a gear every 20 km/h. */
  private drawNeedles(kmh: number) {
    const { speedo, tacho } = COCKPIT;
    const angle = (g: { from: number; to: number }, f: number) => (g.from + (g.to - g.from) * clamp(f, 0, 1)).toFixed(1);
    this.speedoEl.setAttribute('transform', `rotate(${angle(speedo, kmh / speedo.maxKmh)} ${speedo.x} ${speedo.y})`);
    const gear = Math.min(5, 1 + Math.floor(kmh / 20));
    const rpm = kmh < 2 ? 0.12 : 0.22 + Math.min(1, (kmh - (gear - 1) * 20) / 20) * 0.55;
    this.tachoEl.setAttribute('transform', `rotate(${angle(tacho, rpm)} ${tacho.x} ${tacho.y})`);
  }
}
