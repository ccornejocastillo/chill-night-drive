import { COCKPIT } from '../config';
import type { CabinLight } from './light';
import { MirrorLights } from './mirrors';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * The cockpit overlay (docs/design.md §5.5): an SVG with the illustrated car interior, laid exactly
 * over the 3D canvas. Its viewBox is the same 1376×768 frame the camera uses, so both crop alike.
 * The gauge needles follow the speed and the mirrors show lights receding behind the car (small
 * SVG changes). The steering wheel, which turns with the road ahead, and the light of the street
 * lamps sweeping over the cabin are HTML layers over the SVG in the same frame, moved by CSS
 * transforms: the compositor moves them without redrawing the drawing every frame.
 */
export class Cockpit {
  private readonly svg: SVGSVGElement;
  /** The cabin's frame and the motorcycle's. */
  private readonly frames: HTMLElement[];
  private readonly wheelEl: HTMLElement;
  private readonly speedoEl: SVGElement;
  private overLimit = false;
  private readonly tachoEl: SVGElement;
  private readonly mirrors: MirrorLights[];
  private readonly spotEl: HTMLElement;
  private readonly glintEl: HTMLElement;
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
    this.frames = [...el.querySelectorAll<HTMLElement>('.frame')];
    this.wheelEl = q<HTMLElement>('.wheel');
    this.speedoEl = q<SVGElement>('#speedo');
    this.tachoEl = q<SVGElement>('#tacho');
    this.spotEl = q<HTMLElement>('.spot');
    this.glintEl = q<HTMLElement>('.glint');
    void lightMasks(q<HTMLElement>('.sweep'), this.glintEl);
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
    // the HTML frame follows the SVG's viewBox: its scale and offset inside the overlay
    const m = this.svg.getScreenCTM();
    const box = this.el.getBoundingClientRect();
    if (m) for (const frame of this.frames) frame.style.transform = `translate(${(m.e - box.left).toFixed(1)}px, ${(m.f - box.top).toFixed(1)}px) scale(${m.a.toFixed(5)})`;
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
    this.wheelEl.style.transform = `scale(1.04, 0.94) rotate(${((this.steer * 180) / Math.PI).toFixed(1)}deg)`;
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
    // the spot is 1120 × 600 frame pixels: centered on (x, y)
    this.spotEl.style.transform = `translate(${(w.x - 560).toFixed(0)}px, ${(w.y - 300).toFixed(0)}px)`;
    this.spotEl.style.opacity = (w.intensity * COCKPIT.cabinLight.max).toFixed(3);
    // the wheel takes the spot's brightness at its hub (the radial gradient falls off linearly)
    const r = Math.hypot((w.x - HUB[0]) / 560, (w.y - HUB[1]) / 300);
    this.glintEl.style.opacity = (w.intensity * COCKPIT.cabinLight.max * Math.max(0, 1 - r)).toFixed(3);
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

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });

/** The steering column's hub in the frame, where the wheel turns. */
const HUB = [581, 601];

/** An image's luminance, lifted ×`COCKPIT.cabinLight.lift`, as the alpha of a white image (an object URL). */
async function liftedMask(draw: (g: CanvasRenderingContext2D) => void, w: number, h: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return '';
  draw(g);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const lift = COCKPIT.cabinLight.lift;
  for (let i = 0; i < d.length; i += 4) {
    // luminance (sRGB weights), premultiplied by the drawing's own alpha, lifted and clamped
    const lum = ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * d[i + 3]) / 255;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.min(255, lum * lift);
  }
  g.putImageData(img, 0, 0);
  const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? new Blob()), 'image/png'));
  return URL.createObjectURL(blob);
}

const setMask = (el: HTMLElement, url: string) => {
  if (url) el.style.maskImage = el.style.webkitMaskImage = `url(${url})`;
};

/**
 * The masks that weigh the street light: how light each part of the cabin is (`sweep`), and of the
 * wheel (`glint`, inside the turning wheel, so the light on it turns with it). Made once at load (it
 * used to be an SVG mask with a filter, redrawn every frame). Transparent windows give 0: the light
 * never falls on them.
 */
async function lightMasks(sweep: HTMLElement, glint: HTMLElement): Promise<void> {
  const [cabin, wheel] = await Promise.all([loadImage('assets/cabin9.webp'), loadImage('assets/wheel9.webp')]);
  setMask(sweep, await liftedMask((g) => g.drawImage(cabin, 0, 0, 1376, 768), 1376, 768));
  setMask(glint, await liftedMask((g) => g.drawImage(wheel, 0, 0, 512, 512), 512, 512));
}
