import * as THREE from 'three';

// The gauges' faces for the solid cockpits (docs/design.md §5.5).

/** A gauge: its scale, the angles of its ends (degrees clockwise from straight up), and how often it has a mark, a long one and a number. */
export interface Dial {
  max: number;
  from: number;
  to: number;
  tick: number;
  long: number;
  label: number;
  /** From here on the marks are red. */
  red?: number;
  /** The size of the numbers, of a face 512 across. */
  size?: number;
}

/** The angle of the value `v` on a dial, degrees clockwise from straight up. */
export const dialAngle = (d: Pick<Dial, 'max' | 'from' | 'to'>, v: number) => d.from + (d.to - d.from) * Math.max(0, Math.min(1, v / d.max));

/** A gauge's face: green marks and numbers on black. */
export function dialTexture(d: Dial): THREE.CanvasTexture {
  const n = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d141a';
  g.fillRect(0, 0, n, n);
  g.translate(n / 2, n / 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 ${d.size ?? 50}px 'Space Grotesk', system-ui, sans-serif`;
  const has = (v: number, every: number) => Math.abs(v / every - Math.round(v / every)) < 1e-6;
  for (let k = 0; k * d.tick <= d.max + 1e-6; k++) {
    const v = k * d.tick;
    const a = (dialAngle(d, v) * Math.PI) / 180;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    const long = has(v, d.long);
    const red = d.red !== undefined && v >= d.red;
    g.strokeStyle = red ? '#c23340' : long ? '#49c894' : '#2c7a5c';
    g.lineWidth = long ? 10 : 6;
    g.beginPath();
    g.moveTo(sin * (long ? 194 : 208), -cos * (long ? 194 : 208));
    g.lineTo(sin * 234, -cos * 234);
    g.stroke();
    if (has(v, d.label)) {
      g.fillStyle = '#9fe8d0';
      g.fillText(String(v), sin * 146, -cos * 146);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
