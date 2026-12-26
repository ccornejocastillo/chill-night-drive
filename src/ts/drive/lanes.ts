import { type Road, roadMedian } from '../types';

/**
 * Lateral offset of the car's lane from the road's centerline (positive = right of travel).
 * Chile drives on the right: on two-way roads the car takes the inner lane of its half, on one-way
 * roads the second lane from the right on wide roads.
 */
export function laneOffset(road: Road | undefined): number {
  if (!road) return 1.4;
  const [w, , , lanes, oneway] = road;
  const ln = Math.max(1, lanes);
  const median = roadMedian(road);
  const laneW = Math.min(3.6, (w - 0.6 - median) / ln);
  const half = (laneW * ln) / 2;
  if (oneway) {
    const lane = ln >= 3 ? ln - 2 : ln - 1;
    return -half + laneW * (lane + 0.5);
  }
  if (ln === 1) return 0.6;
  const perDirection = Math.max(1, Math.floor(ln / 2));
  const j = perDirection >= 3 ? perDirection - 2 : perDirection - 1;
  return median / 2 + laneW * (j + 0.5) + (ln % 2 ? laneW / 2 : 0);
}

/** Offsets of every lane that goes the road's own way (positive = right of travel), from the innermost out. */
export function laneOffsets(road: Road): number[] {
  const [w, , , lanes, oneway] = road;
  const ln = Math.max(1, lanes);
  const median = roadMedian(road);
  const laneW = Math.min(3.6, (w - 0.6 - median) / ln);
  if (oneway) return Array.from({ length: ln }, (_, j) => (j + 0.5 - ln / 2) * laneW);
  if (ln === 1) return [0.6];
  return Array.from({ length: Math.floor(ln / 2) }, (_, j) => median / 2 + laneW * (j + 0.5) + (ln % 2 ? laneW / 2 : 0));
}
