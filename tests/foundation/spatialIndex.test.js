import { describe, it, expect } from 'vitest';
import { PointIndex, SegmentIndex } from '../../src/geo/SpatialIndex.js';
import { haversine, nearestOnPolyline, distancePointToSegmentM } from '../../src/geo/geom.js';
import { mulberry32 } from '../../src/core/rng.js';

const BB = { west: 79.6, south: 11.8, east: 79.92, north: 12.08 };

function randomPoints(n, seed) {
  const rnd = mulberry32(seed);
  const items = new Array(n);
  for (let i = 0; i < n; i++) {
    items[i] = { id: `p${i}`, lon: BB.west + rnd() * (BB.east - BB.west), lat: BB.south + rnd() * (BB.north - BB.south), group: i % 3 };
  }
  return items;
}

function bruteNearest(items, lon, lat, k, maxM = Infinity, filter = null) {
  const out = [];
  for (const it of items) {
    if (filter && !filter(it)) continue;
    const d = haversine(lon, lat, it.lon, it.lat);
    if (d <= maxM) out.push({ item: it, distM: d });
  }
  out.sort((a, b) => a.distM - b.distM);
  return out.slice(0, k);
}

describe('PointIndex (50k points) vs brute force', () => {
  const items = randomPoints(50000, 1);
  const t0 = performance.now();
  const idx = new PointIndex(items);
  const buildMs = performance.now() - t0;
  const rnd = mulberry32(2);
  const queries = Array.from({ length: 300 }, () => [BB.west + rnd() * 0.32, BB.south + rnd() * 0.28]);

  it('builds quickly', () => {
    expect(idx.size).toBe(50000);
    expect(buildMs).toBeLessThan(3000);
  });

  it('nearest k=1 equals brute force (id and distance)', () => {
    for (const [lon, lat] of queries) {
      const r = idx.nearest(lon, lat);
      const b = bruteNearest(items, lon, lat, 1);
      expect(r).toHaveLength(1);
      expect(r[0].item).toBe(b[0].item);
      expect(r[0].distM).toBeCloseTo(b[0].distM, 6);
    }
  });

  it('nearest k=7 equals brute force, ascending', () => {
    for (const [lon, lat] of queries.slice(0, 120)) {
      const r = idx.nearest(lon, lat, { k: 7 });
      const b = bruteNearest(items, lon, lat, 7);
      expect(r.map((x) => x.item.id)).toEqual(b.map((x) => x.item.id));
      for (let i = 1; i < r.length; i++) expect(r[i].distM).toBeGreaterThanOrEqual(r[i - 1].distM);
    }
  });

  it('honours maxM and filter', () => {
    for (const [lon, lat] of queries.slice(0, 80)) {
      const r = idx.nearest(lon, lat, { k: 5, maxM: 800, filter: (it) => it.group === 1 });
      const b = bruteNearest(items, lon, lat, 5, 800, (it) => it.group === 1);
      expect(r.map((x) => x.item.id)).toEqual(b.map((x) => x.item.id));
      for (const x of r) {
        expect(x.distM).toBeLessThanOrEqual(800);
        expect(x.item.group).toBe(1);
      }
    }
    expect(idx.nearest(0, 0, { maxM: 1000 })).toEqual([]);
    expect(idx.nearestOne(BB.west, BB.south, { maxM: 1 })).toBeNull();
    expect(idx.nearest(79.8, 11.9, { k: 0 })).toEqual([]);
  });

  it('within(lon,lat,r) equals brute force and is sorted', () => {
    for (const [lon, lat] of queries.slice(0, 60)) {
      const r = idx.within(lon, lat, 1500);
      const b = bruteNearest(items, lon, lat, Infinity, 1500);
      expect(r.map((x) => x.item.id)).toEqual(b.map((x) => x.item.id));
    }
  });

  it('bbox(w,s,e,n) returns exactly the points inside', () => {
    const box = [79.7, 11.9, 79.72, 11.95];
    const r = idx.bbox(...box).map((i) => i.id).sort();
    const b = items.filter((i) => i.lon >= box[0] && i.lon <= box[2] && i.lat >= box[1] && i.lat <= box[3]).map((i) => i.id).sort();
    expect(r).toEqual(b);
    expect(r.length).toBeGreaterThan(50);
  });

  it('a 2000-query nearest workload is fast', () => {
    const t = performance.now();
    for (let i = 0; i < 2000; i++) idx.nearest(queries[i % queries.length][0], queries[i % queries.length][1], { k: 3 });
    expect(performance.now() - t).toBeLessThan(2500);
  });
});

describe('PointIndex edge cases', () => {
  it('handles empty input and drops items without finite coordinates', () => {
    const empty = new PointIndex([]);
    expect(empty.size).toBe(0);
    expect(empty.nearest(79.8, 11.9)).toEqual([]);
    expect(empty.within(79.8, 11.9, 1000)).toEqual([]);
    expect(empty.bbox(0, 0, 1, 1)).toEqual([]);
    const idx = new PointIndex([{ id: 'a', lon: 79.8, lat: 11.9 }, { id: 'b', lon: NaN, lat: 11.9 }, null, { id: 'c', lon: 79.81, lat: 11.9 }]);
    expect(idx.size).toBe(2);
    expect(idx.items.map((i) => i.id)).toEqual(['a', 'c']);
  });

  it('keeps the item objects by reference and breaks nothing for coincident points', () => {
    const a = { id: 'a', lon: 79.8, lat: 11.9, extra: { x: 1 } };
    const b = { id: 'b', lon: 79.8, lat: 11.9 };
    const idx = new PointIndex([a, b]);
    const r = idx.nearest(79.8, 11.9, { k: 2 });
    expect(r).toHaveLength(2);
    expect(r.map((x) => x.item).sort((p, q) => (p.id < q.id ? -1 : 1))).toEqual([a, b]);
    expect(r[0].distM).toBe(0);
    expect(r.find((x) => x.item === a).item.extra).toBe(a.extra);
  });

  it('fromArrays indexes typed-array columns', () => {
    const lon = new Float64Array([79.80, 79.81, 79.82, 0]);
    const lat = new Float64Array([11.9, 11.9, 11.9, 0]);
    const idx = PointIndex.fromArrays(lon, lat, { count: 3, ids: ['x', 'y', 'z', 'ignored'] });
    expect(idx.size).toBe(3);
    const r = idx.nearestOne(79.8199, 11.9);
    expect(r.item).toEqual({ id: 'z', index: 2, lon: 79.82, lat: 11.9 });
  });
});

function randomSegments(n, seed) {
  const rnd = mulberry32(seed);
  const segs = new Array(n);
  for (let i = 0; i < n; i++) {
    let lon = BB.west + rnd() * (BB.east - BB.west);
    let lat = BB.south + rnd() * (BB.north - BB.south);
    const coords = [[lon, lat]];
    const nv = 1 + Math.floor(rnd() * 5);
    for (let k = 0; k < nv; k++) {
      lon += (rnd() - 0.5) * 0.002;
      lat += (rnd() - 0.5) * 0.002;
      coords.push([lon, lat]);
    }
    segs[i] = { id: `s${i}`, coords, group: i % 4 };
  }
  return segs;
}

function bruteSeg(segs, lon, lat) {
  let best = { segIndex: -1, distM: Infinity };
  for (let i = 0; i < segs.length; i++) {
    const c = segs[i].coords;
    for (let j = 0; j < c.length - 1; j++) {
      const d = distancePointToSegmentM(lon, lat, c[j][0], c[j][1], c[j + 1][0], c[j + 1][1]);
      if (d < best.distM) best = { segIndex: i, distM: d };
    }
  }
  return best;
}

describe('SegmentIndex (100k segments) vs brute force', () => {
  const segs = randomSegments(100000, 5);
  const t0 = performance.now();
  const idx = new SegmentIndex(segs);
  const buildMs = performance.now() - t0;
  const rnd = mulberry32(6);
  const queries = Array.from({ length: 60 }, () => [BB.west + rnd() * 0.32, BB.south + rnd() * 0.28]);

  it('builds quickly', () => {
    expect(idx.size).toBe(100000);
    expect(buildMs).toBeLessThan(4000);
  });

  it('nearest equals the brute-force closest segment (index and distance)', () => {
    for (const [lon, lat] of queries) {
      const r = idx.nearest(lon, lat);
      const b = bruteSeg(segs, lon, lat);
      expect(r.segIndex).toBe(b.segIndex);
      expect(r.distM).toBeCloseTo(b.distM, 6);
      // reported point lies on that polyline at that distance
      expect(haversine(lon, lat, r.lon, r.lat)).toBeCloseTo(r.distM, 6);
      expect(r.t).toBeGreaterThanOrEqual(0);
      expect(r.t).toBeLessThanOrEqual(1);
    }
  });

  it('nearestK is ascending and its head equals nearest', () => {
    for (const [lon, lat] of queries.slice(0, 4)) {
      const r = idx.nearestK(lon, lat, { k: 6 });
      expect(r).toHaveLength(6);
      for (let i = 1; i < r.length; i++) expect(r[i].distM).toBeGreaterThanOrEqual(r[i - 1].distM);
      expect(r[0].segIndex).toBe(idx.nearest(lon, lat).segIndex);
      const ds = segs.map((s, i) => ({ i, d: nearestOnPolyline(lon, lat, s.coords).distM })).sort((a, b) => a.d - b.d).slice(0, 6);
      expect(r.map((x) => x.segIndex)).toEqual(ds.map((x) => x.i));
    }
  });

  it('maxM returns null when nothing is that close, filter excludes segments', () => {
    expect(idx.nearest(0, 0, { maxM: 500 })).toBeNull();
    const [lon, lat] = queries[0];
    const r = idx.nearest(lon, lat, { filter: (s) => s.group === 2 });
    expect(segs[r.segIndex].group).toBe(2);
    const near = idx.nearest(lon, lat);
    expect(idx.nearest(lon, lat, { maxM: near.distM + 0.5 }).segIndex).toBe(near.segIndex);
    expect(idx.nearest(lon, lat, { maxM: near.distM - 0.5 })).toBeNull();
  });

  it('withinRadius equals brute force; withinBBox is a superset of intersecting segments', () => {
    const [lon, lat] = queries[3];
    const r = idx.withinRadius(lon, lat, 600);
    const b = [];
    for (let i = 0; i < segs.length; i++) if (nearestOnPolyline(lon, lat, segs[i].coords).distM <= 600) b.push(i);
    expect(r.map((x) => x.segIndex).sort((p, q) => p - q)).toEqual(b);
    const box = [79.70, 11.90, 79.71, 11.91];
    const got = new Set(idx.withinBBox(...box));
    for (let i = 0; i < segs.length; i += 7) {
      const hit = segs[i].coords.some((c) => c[0] >= box[0] && c[0] <= box[2] && c[1] >= box[1] && c[1] <= box[3]);
      if (hit) expect(got.has(i)).toBe(true);
    }
  });

  it('a 3000-query nearest workload is fast', () => {
    const t = performance.now();
    for (let i = 0; i < 3000; i++) idx.nearest(queries[i % queries.length][0], queries[i % queries.length][1]);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('SegmentIndex semantics', () => {
  const segs = [
    { id: 'EW', coords: [[79.80, 11.94], [79.82, 11.94]] },
    { id: 'NS', coords: [[79.81, 11.93], [79.81, 11.95]] },
    { id: 'L', coords: [[79.83, 11.93], [79.83, 11.94], [79.84, 11.94]] },
    { id: 'empty', coords: [] },
    { id: 'dot', coords: [[79.7, 11.9]] },
  ];
  const idx = new SegmentIndex(segs);

  it('indexes by array position, skips empty polylines, supports single-vertex segments', () => {
    expect(idx.size).toBe(4);
    expect(idx.nearest(79.7001, 11.9).segIndex).toBe(4);
    expect(idx.nearest(79.8101, 11.9401, { maxM: 100 }).segIndex).toBeLessThanOrEqual(1);
    expect(new SegmentIndex([]).nearest(79.8, 11.9)).toBeNull();
  });

  it('a point on a road is distance ~0, t is the length fraction, closest point lies on the road', () => {
    const r = idx.nearest(79.805, 11.94);
    expect(r.segIndex).toBe(0);
    expect(r.distM).toBeLessThan(0.01);
    expect(r.t).toBeCloseTo(0.25, 3);
    const l = idx.nearest(79.835, 11.9401);
    expect(l.segIndex).toBe(2);
    expect(l.seg).toBe(1);
    expect(l.t).toBeGreaterThan(0.5);
    const off = idx.nearest(79.7995, 11.94);
    expect(off.segIndex).toBe(0);
    expect(off.lon).toBeCloseTo(79.80, 9);
    expect(off.t).toBe(0);
  });
});
