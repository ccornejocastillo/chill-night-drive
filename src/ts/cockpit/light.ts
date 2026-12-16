import { COCKPIT } from '../config';

/** Where street light falls on the cabin now: a spot in cockpit-frame coordinates, and how bright (0–1). */
export interface CabinLight {
  x: number;
  y: number;
  intensity: number;
}

/**
 * The light of the street lamps around the car, as it falls into the cabin (docs/design.md §5.5).
 * A lamp ahead lights the top of the dashboard; as the car passes under it the light slides down
 * over the wheel and the seats and fades behind. Lamps on the left light the left of the cabin.
 * `bulbs` holds x, height, z per bulb; the camera is given by its position and forward direction.
 */
export function cabinLight(bulbs: ArrayLike<number>, cx: number, cz: number, fx: number, fz: number): CabinLight {
  const { reachAhead, reachSide, centerX, sideScale, topY, perMeter, bottomY } = COCKPIT.cabinLight;
  const len = Math.hypot(fx, fz) || 1;
  const [ux, uz] = [fx / len, fz / len];
  let sum = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i + 2 < bulbs.length; i += 3) {
    const dx = bulbs[i] - cx;
    const dz = bulbs[i + 2] - cz;
    // ahead (+) or behind (-), and to the right (+) or left (-)
    const f = dx * ux + dz * uz;
    const s = dz * ux - dx * uz;
    if (f < -reachAhead || f > 2 * reachAhead || Math.abs(s) > 3 * reachSide) continue;
    const w = Math.exp(-((f - 2) ** 2) / (2 * reachAhead ** 2)) * Math.exp(-(s ** 2) / (2 * reachSide ** 2));
    sum += w;
    sx += w * (centerX + Math.max(-1, Math.min(1, s / reachSide)) * sideScale);
    sy += w * Math.max(topY, Math.min(bottomY, topY + (reachAhead - f) * perMeter));
  }
  if (sum < 1e-4) return { x: centerX, y: topY, intensity: 0 };
  return { x: sx / sum, y: sy / sum, intensity: Math.min(1, sum) };
}
