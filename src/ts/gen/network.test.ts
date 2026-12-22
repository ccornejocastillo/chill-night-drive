import { describe, expect, it } from 'vitest';
import { Network, type Way } from './network';

const local = (): Way => ({ name: 'Street', lanes: 2, width: 7, oneway: false, maxspeed: 30, main: false, rank: 0, sidewalks: 'all' });
const avenue: Way = { name: 'Avenida', lanes: 4, width: 14, oneway: false, maxspeed: 50, main: true, rank: 2, sidewalks: 'district' };

describe('Network', () => {
  it('turns every crossing into a shared node, and streets keep going through it', () => {
    const net = new Network();
    net.addLine([[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]], local());
    net.addLine([[50, 0], [50, 100]], local());
    net.addLine([[0, 50], [100, 50]], local());
    net.splitCrossings();
    expect(net.deadEnds()).toEqual([]);
    // the middle crossing has four edges
    expect(net.junctions().some((j) => j.p[0] === 50 && j.p[1] === 50 && j.edges.length === 4)).toBe(true);
    // three streets: the loop and the two lines, each one polyline
    expect(net.polylines().length).toBe(3);
  });

  it('joins a street that ends just short of another', () => {
    const net = new Network();
    net.addLine([[0, 0], [100, 0]], avenue);
    net.addLine([[50, 3], [50, 80], [0, 80], [0, 0]], local());
    net.splitCrossings();
    expect(net.deadEnds().length).toBe(1); // only the avenue's east end, which goes nowhere
  });

  it('drops a local street hugging an avenue, and prunes what is left hanging', () => {
    const net = new Network();
    net.addLine([[0, 0], [200, 0], [200, 100], [0, 100], [0, 0]], avenue);
    // runs 8 m from the avenue, joined at both ends by short links
    net.addLine([[0, 8], [200, 8]], local());
    net.addLine([[100, 0], [100, 100]], local());
    net.splitCrossings();
    net.collapseShort();
    net.dropParallel(16);
    net.pruneDeadEnds();
    expect(net.deadEnds()).toEqual([]);
    const names = net.polylines().map((l) => net.ways[l.way].name);
    expect(names.filter((n) => n === 'Street').length).toBe(1);
  });

  it('keeps only the largest connected piece', () => {
    const net = new Network();
    net.addLine([[0, 0], [100, 0], [100, 100], [0, 0]], avenue);
    net.addLine([[500, 500], [600, 500], [600, 600], [500, 500]], local());
    net.keepLargestComponent();
    expect(net.liveEdges.length).toBe(3);
  });

  it('joins a street that ends nowhere to the street ahead of it', () => {
    const net = new Network();
    net.addLine([[0, 0], [200, 0], [200, 200], [0, 200], [0, 0]], local());
    // a street from the bottom edge stopping 40 m short of the top one
    net.addLine([[100, 0], [100, 160]], local());
    net.splitCrossings();
    net.closeDeadEnds(70, 0.9);
    net.splitCrossings();
    expect(net.deadEnds()).toEqual([]);
    expect(net.junctions().some((j) => Math.abs(j.p[0] - 100) < 1 && Math.abs(j.p[1] - 200) < 1)).toBe(true);
  });

  it('merges junctions a few meters apart into one', () => {
    const net = new Network();
    net.addLine([[0, 0], [300, 0], [300, 200], [0, 200], [0, 0]], local());
    // two cross streets 10 m apart, joined along the bottom edge
    net.addLine([[150, 0], [150, 200]], local());
    net.addLine([[160, 0], [160, 200]], local());
    net.splitCrossings();
    const before = net.junctions().length;
    net.mergeJunctions(22);
    expect(net.junctions().length).toBe(before - 2);
  });
});


describe('Network.cutNear', () => {
  it('cuts the local streets a line comes near, and keeps the main roads', () => {
    const net = new Network();
    net.addLine([[0, 0], [400, 0]], avenue);
    // a block of local streets north of the avenue, meeting it at 100, 200 and 300
    net.addLine([[100, 0], [100, -100], [200, -100], [300, -100], [300, 0]], local());
    net.addLine([[200, 0], [200, -100]], local());
    net.splitCrossings();
    // a skyway coming down to (100, 0) from the north-east, low over the block's back street
    const kept = net.cutNear([[100, 0], [180, -120]], 5);
    expect(kept).toEqual([]);
    const lines = net.polylines().map((l) => l.pts);
    expect(lines.some((pts) => pts.some(([x, z]) => x === 100 && z === -100))).toBe(false);
    expect(lines.some((pts) => pts.some(([x, z]) => x === 300 && z === -100))).toBe(true);
    expect(net.deadEnds().length).toBe(2); // the avenue's ends
  });
});
