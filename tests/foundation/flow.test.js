import { describe, it, expect } from 'vitest';
import { Grid, NEIGHBOR_DC, NEIGHBOR_DR } from '../../src/geo/Grid.js';
import {
  fillDepressions, depressionDepth, d8FlowDirections, d8Downstream, flowAccumulation, catchmentOutlets, flowPath,
} from '../../src/geo/flow.js';
import { mulberry32 } from '../../src/core/rng.js';

/** n x m grid of ~40 m square cells near Puducherry */
function squareGrid(cols, rows = cols) {
  const phi = 11.9;
  const dLon = 40 / (111320 * Math.cos((phi * Math.PI) / 180));
  const dLat = 40 / 110574;
  return new Grid({ west: 79.8, south: 11.9, east: 79.8 + cols * dLon, north: 11.9 + rows * dLat, cols, rows, cellMeters: 40 });
}

const onBorder = (g, i) => {
  const c = i % g.cols;
  const r = Math.floor(i / g.cols);
  return c === 0 || r === 0 || c === g.cols - 1 || r === g.rows - 1;
};

/** O(n * iterations) reference: filled[i] = min over paths to an outlet of the max elevation along the path */
function minimaxFill(elev, g, mask, edgesAreOutlets) {
  const f = new Float64Array(g.size).fill(Infinity);
  const outlet = new Uint8Array(g.size);
  for (let i = 0; i < g.size; i++) {
    if ((mask && mask[i]) || (edgesAreOutlets && onBorder(g, i))) {
      outlet[i] = 1;
      f[i] = elev[i];
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < g.size; i++) {
      if (outlet[i]) continue;
      let best = f[i];
      g.neighbors8(i, (j) => {
        const v = Math.max(elev[i], f[j]);
        if (v < best) best = v;
      });
      if (best < f[i]) {
        f[i] = best;
        changed = true;
      }
    }
  }
  return f;
}

describe('fillDepressions (Priority-Flood)', () => {
  it('equals the brute-force minimax spill level on random terrain (with and without outlet masks)', () => {
    const g = squareGrid(25);
    const rnd = mulberry32(31);
    for (const useMask of [false, true]) {
      for (let trial = 0; trial < 4; trial++) {
        const elev = new Float32Array(g.size);
        for (let i = 0; i < g.size; i++) elev[i] = Math.fround(rnd() * 50);
        const mask = new Uint8Array(g.size);
        if (useMask) for (let k = 0; k < 6; k++) mask[Math.floor(rnd() * g.size)] = 1;
        const got = fillDepressions(elev, g, useMask ? mask : null);
        const want = minimaxFill(elev, g, useMask ? mask : null, true);
        for (let i = 0; i < g.size; i++) expect(got[i]).toBe(want[i]);
      }
    }
    // edgesAreOutlets:false with a mask only
    const elev = new Float32Array(g.size);
    for (let i = 0; i < g.size; i++) elev[i] = Math.fround(rnd() * 50);
    const mask = new Uint8Array(g.size);
    mask[g.idx(12, 12)] = 1;
    const closed = fillDepressions(elev, g, mask, { edgesAreOutlets: false });
    const ref = minimaxFill(elev, g, mask, false);
    for (let i = 0; i < g.size; i++) expect(closed[i]).toBe(ref[i]);
  });

  describe('bowl on a south-draining slope', () => {
    const g = squareGrid(40);
    const elev = new Float32Array(g.size);
    for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) elev[g.idx(c, r)] = 100 - r;
    for (let r = 10; r <= 14; r++) for (let c = 10; c <= 14; c++) elev[g.idx(c, r)] -= 5;
    const original = Float32Array.from(elev);
    const filled = fillDepressions(elev, g);

    it('does not modify the input and never lowers a cell', () => {
      expect(Array.from(elev)).toEqual(Array.from(original));
      for (let i = 0; i < g.size; i++) expect(filled[i]).toBeGreaterThanOrEqual(elev[i]);
    });

    it('raises the bowl exactly to its lowest rim (spill) elevation and leaves everything else', () => {
      // rim = the row below the bowl (row 15 -> 85 m); the bowl's top row is already 85
      for (let r = 10; r <= 14; r++) for (let c = 10; c <= 14; c++) expect(filled[g.idx(c, r)]).toBe(85);
      let changed = 0;
      for (let i = 0; i < g.size; i++) if (filled[i] !== elev[i]) changed++;
      expect(changed).toBe(4 * 5); // rows 11..14 only (row 10 was already at 85)
      const depth = depressionDepth(elev, filled);
      expect(Math.max(...depth)).toBeCloseTo(4, 5);
      expect(depth[g.idx(12, 12)]).toBeCloseTo(2, 5);
      expect(depth[g.idx(20, 20)]).toBe(0);
    });

    it('with an epsilon, filled cells get a strict drainage gradient (no flats left)', () => {
      const f = fillDepressions(elev, g, null, { epsilon: 1e-3 });
      for (let i = 0; i < g.size; i++) {
        if (onBorder(g, i)) continue;
        let lower = false;
        g.neighbors8(i, (j) => {
          if (f[j] < f[i]) lower = true;
        });
        expect(lower).toBe(true);
      }
      expect(f[g.idx(12, 12)] - 85).toBeLessThan(0.05);
    });

    it('the filled DEM drains: every cell reaches a terminal cell along non-increasing elevation', () => {
      const dir = d8FlowDirections(filled, g);
      const down = d8Downstream(dir, g);
      for (let i = 0; i < g.size; i++) {
        const path = flowPath(down, i);
        expect(path.length).toBeLessThan(g.size);
        const last = path[path.length - 1];
        expect(dir[last]).toBe(-1);
        for (let k = 1; k < path.length; k++) expect(filled[path[k]]).toBeLessThanOrEqual(filled[path[k - 1]]);
      }
    });
  });

  it('a mask outlet (sea) drains a basin that the border would otherwise fill', () => {
    const g = squareGrid(20);
    const elev = new Float32Array(g.size).fill(50);
    for (let r = 5; r < 15; r++) for (let c = 5; c < 15; c++) elev[g.idx(c, r)] = 20; // big basin
    const mask = new Uint8Array(g.size);
    mask[g.idx(10, 10)] = 1; // sea cell inside the basin
    elev[g.idx(10, 10)] = 0;
    const without = fillDepressions(elev, g);
    expect(without[g.idx(7, 7)]).toBe(50);
    const withSea = fillDepressions(elev, g, mask);
    expect(withSea[g.idx(7, 7)]).toBe(20);
    expect(withSea[g.idx(10, 10)]).toBe(0);
  });

  it('accepts the options object as the third argument', () => {
    const g = squareGrid(10);
    const elev = new Float32Array(g.size).fill(5);
    elev[g.idx(5, 5)] = 1;
    const f = fillDepressions(elev, g, { edgesAreOutlets: true });
    expect(f[g.idx(5, 5)]).toBe(5);
  });
});

describe('d8FlowDirections / flowAccumulation', () => {
  it('steepest descent on tilted planes (true metric distances)', () => {
    const g = squareGrid(30);
    const south = new Float32Array(g.size);
    const se = new Float32Array(g.size);
    for (let r = 0; r < 30; r++) {
      for (let c = 0; c < 30; c++) {
        south[g.idx(c, r)] = 100 - r;
        se[g.idx(c, r)] = 100 - c - r;
      }
    }
    const dS = d8FlowDirections(south, g);
    const dSE = d8FlowDirections(se, g);
    for (let r = 0; r < 29; r++) for (let c = 0; c < 30; c++) expect(dS[g.idx(c, r)]).toBe(4); // S
    for (let r = 1; r < 29; r++) for (let c = 1; c < 29; c++) expect(dSE[g.idx(c, r)]).toBe(3); // SE
    expect(NEIGHBOR_DC[3]).toBe(1);
    expect(NEIGHBOR_DR[3]).toBe(1);
    for (let c = 0; c < 30; c++) expect(dS[g.idx(c, 29)]).toBe(-1); // bottom row drains off the grid
  });

  it('flow accumulation on the south plane is row+1 and conserves the total', () => {
    const g = squareGrid(30);
    const z = new Float32Array(g.size);
    for (let r = 0; r < 30; r++) for (let c = 0; c < 30; c++) z[g.idx(c, r)] = 100 - r;
    const dir = d8FlowDirections(z, g);
    const acc = flowAccumulation(dir, g);
    for (let r = 0; r < 30; r++) for (let c = 0; c < 30; c++) expect(acc[g.idx(c, r)]).toBe(r + 1);
    let terminal = 0;
    for (let i = 0; i < g.size; i++) if (dir[i] === -1) terminal += acc[i];
    expect(terminal).toBe(g.size);
    const w = new Float32Array(g.size).fill(2.5);
    const acc2 = flowAccumulation(dir, g, w);
    expect(acc2[g.idx(7, 29)]).toBeCloseTo(30 * 2.5, 4);
  });

  it('roof terrain: catchments split at the ridge and accumulation is conserved', () => {
    const g = squareGrid(40);
    const z = new Float32Array(g.size);
    for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) z[g.idx(c, r)] = 100 - Math.abs(c - 20) * 2 - r * 0.5;
    const filled = fillDepressions(z, g);
    expect(Array.from(filled)).toEqual(Array.from(z)); // no depressions on a roof
    const dir = d8FlowDirections(filled, g);
    const roots = catchmentOutlets(dir, g);
    const west = new Set();
    const east = new Set();
    for (let r = 0; r < 40; r++) {
      for (let c = 0; c < 40; c++) (c < 20 ? west : east).add(roots[g.idx(c, r)]);
    }
    expect(west.size).toBe(1);
    expect(east.size).toBe(1);
    expect([...west][0]).not.toBe([...east][0]);
    expect(roots[g.idx(20, 5)]).toBe([...east][0]); // ridge cells drain east (first max in N,NE,E,... order)
    const acc = flowAccumulation(dir, g);
    let total = 0;
    for (let i = 0; i < g.size; i++) if (dir[i] === -1) total += acc[i];
    expect(total).toBe(g.size);
  });

  it('resolves flats: every cell of a flat plateau drains to the outlet', () => {
    const g = squareGrid(12);
    const z = new Float32Array(g.size).fill(5);
    const mask = new Uint8Array(g.size);
    for (let r = 0; r < 12; r++) mask[g.idx(11, r)] = 1; // sea along the east edge
    const filled = fillDepressions(z, g, mask, { edgesAreOutlets: false });
    expect(Array.from(filled)).toEqual(Array.from(z));
    const dir = d8FlowDirections(filled, g, { outlets: mask, edgesAreOutlets: false });
    const down = d8Downstream(dir, g);
    for (let i = 0; i < g.size; i++) {
      const path = flowPath(down, i);
      expect(mask[path[path.length - 1]]).toBe(1);
    }
    const acc = flowAccumulation(dir, g);
    let total = 0;
    for (let i = 0; i < g.size; i++) if (mask[i]) total += acc[i];
    expect(total).toBe(g.size);
    for (let r = 0; r < 12; r++) expect(dir[g.idx(11, r)]).toBe(-1);
  });

  it('outlet cells are always terminal even if a lower neighbour exists', () => {
    const g = squareGrid(8);
    const z = new Float32Array(g.size);
    for (let i = 0; i < g.size; i++) z[i] = 10 - (i % 8);
    const mask = new Uint8Array(g.size);
    mask[g.idx(2, 3)] = 1;
    const dir = d8FlowDirections(z, g, { outlets: mask });
    expect(dir[g.idx(2, 3)]).toBe(-1);
  });

  it('catchmentOutlets, flowPath and d8Downstream agree', () => {
    const g = squareGrid(10);
    const z = new Float32Array(g.size);
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) z[g.idx(c, r)] = 50 - r;
    const dir = d8FlowDirections(z, g);
    const down = d8Downstream(dir, g);
    expect(down[g.idx(3, 2)]).toBe(g.idx(3, 3));
    expect(down[g.idx(3, 9)]).toBe(-1);
    const path = flowPath(down, g.idx(3, 0));
    expect(path).toHaveLength(10);
    expect(flowPath(down, g.idx(3, 0), 4)).toHaveLength(4);
    const roots = catchmentOutlets(dir, g);
    expect(roots[g.idx(3, 0)]).toBe(g.idx(3, 9));
  });

  it('handles the full 871x774 grid in a few seconds', () => {
    const g = Grid.fromBBox({ west: 79.6, south: 11.8, east: 79.92, north: 12.08 }, 40);
    const rnd = mulberry32(2);
    const z = new Float32Array(g.size);
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        z[g.idx(c, r)] = 30 + 8 * Math.sin(c * 0.02) * Math.cos(r * 0.025) + (c / g.cols) * -30 + rnd() * 0.3;
      }
    }
    const t = performance.now();
    const filled = fillDepressions(z, g);
    const dir = d8FlowDirections(filled, g);
    const acc = flowAccumulation(dir, g);
    const ms = performance.now() - t;
    expect(ms).toBeLessThan(6000);
    let total = 0;
    for (let i = 0; i < g.size; i++) if (dir[i] === -1) total += acc[i];
    expect(total).toBe(g.size);
  });
});
