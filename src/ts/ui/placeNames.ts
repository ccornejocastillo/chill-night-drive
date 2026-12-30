import type { Box } from './avenueNames';

// The places' names on the big map, kept off each other and off the car. Pure geometry, tested on its own.

/** How far up or down a name may move, in steps of this many px, the nearest first. */
const STEP = 2;
const REACH = 40;

const clash = (a: Box, b: Box) => Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h;

/**
 * Where each name goes, given where it would (`names`, the first ones having the say): the nearest place straight
 * up or down that is clear of `taken` and of the names before it, or its own if there is none.
 */
export function placeNames(names: readonly Box[], taken: readonly Box[]): Box[] {
  const out: Box[] = [];
  for (const name of names) {
    let at = name;
    for (let d = 0; d <= REACH; d += STEP) {
      const free = [-d, d].map((dy) => ({ ...name, y: name.y + dy })).find((b) => ![...taken, ...out].some((t) => clash(b, t)));
      if (free) {
        at = free;
        break;
      }
    }
    out.push(at);
  }
  return out;
}
