import { HANDLEBARS } from '../config';
import type { CabinLight } from './light';
import { MirrorLights } from './mirrors';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEG = 180 / Math.PI;

/** Angle of the speedometer's needle at a speed, degrees clockwise from straight up. */
export function needleAngle(kmh: number): number {
  const { maxKmh, from, to } = HANDLEBARS.speedo;
  return from + (to - from) * Math.max(0, Math.min(1, kmh / maxKmh));
}

/**
 * What the rider sees of the motorcycle (docs/design.md §5.5): tank, handlebars, gloves, one round
 * clock and bar-end mirrors, over the 3D view in the cockpit's frame. The bike leans on the screen by
 * what the camera does not, the bars turn with the front wheel and the metal's edges light up under
 * the street lamps. Everything moves by transforms and opacity, except the lights in the two mirrors.
 */
export class Handlebars {
  private readonly leanEl: HTMLElement;
  private readonly barsEl: HTMLElement;
  private readonly needleEl: HTMLElement;
  private readonly shineEl: SVGElement;
  private readonly mirrors: MirrorLights[];
  private shine = 0;

  constructor(el: HTMLElement) {
    const q = <T extends Element>(sel: string) => {
      const found = el.querySelector<T>(sel);
      if (!found) throw new Error(`handlebars: ${sel} not found`);
      return found;
    };
    this.leanEl = q('.lean');
    this.barsEl = q('.bars');
    this.needleEl = q('.needle');
    this.shineEl = q('.shine');
    this.mirrors = ['left', 'right'].map((s) => new MirrorLights(q<SVGGElement>(`.mirror.${s} .lights`), { ...HANDLEBARS.mirror, side: s === 'left' }));
    drawDial(q('#bikeDial'));
  }

  /**
   * @param turn the front wheel's angle (radians, positive = right)
   * @param lean how far the bike leans on the screen, over what the camera leans (radians, positive = right)
   */
  update(dt: number, turn: number, lean: number, kmh: number, limitKmh: number, light: CabinLight) {
    this.leanEl.style.transform = `rotate(${(lean * DEG).toFixed(2)}deg)`;
    this.barsEl.style.transform = `rotate(${(turn * HANDLEBARS.turn).toFixed(2)}deg)`;
    this.needleEl.style.transform = `rotate(${needleAngle(kmh).toFixed(1)}deg)`;
    this.needleEl.classList.toggle('over', kmh > limitKmh + 1);
    this.shine += (light.intensity - this.shine) * Math.min(1, dt * 8);
    const [dark, lit] = HANDLEBARS.shine;
    this.shineEl.style.opacity = (dark + (lit - dark) * this.shine).toFixed(2);
    for (const m of this.mirrors) m.update(dt, kmh / 3.6);
  }
}

/** The clock's face: a tick every 10 km/h and a number every 40, around (0, -84). */
function drawDial(group: Element) {
  for (let v = 0; v <= HANDLEBARS.speedo.maxKmh; v += 10) {
    const a = needleAngle(v) / DEG;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    const long = v % 20 === 0;
    const tick = document.createElementNS(SVG_NS, 'line');
    const inner = long ? 56 : 61;
    for (const [k, value] of Object.entries({ x1: sin * inner, y1: -84 - cos * inner, x2: sin * 66, y2: -84 - cos * 66 })) tick.setAttribute(k, value.toFixed(1));
    tick.setAttribute('stroke', '#5dffb0');
    tick.setAttribute('stroke-opacity', long ? '0.75' : '0.4');
    tick.setAttribute('stroke-width', long ? '2.5' : '1.5');
    group.appendChild(tick);
    if (v % 40) continue;
    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute('x', (sin * 42).toFixed(1));
    label.setAttribute('y', (-84 - cos * 42).toFixed(1));
    label.textContent = String(v);
    group.appendChild(label);
  }
}
