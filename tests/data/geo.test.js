/**
 * DATA-BUILD-GEO tests — run against the REAL baked outputs in public/geographic_data (roads, road graph,
 * intersections, coastline, sea, water, boundaries, landuse, urban extent, surface/landcover rasters) and the
 * metadata fragments in data-raw/parts, plus small synthetic unit tests of scripts/lib/geo-*.mjs.
 *
 *   npx vitest run tests/data/geo.test.js
 *
 * Independence: haversine, point-in-polygon, bilinear sampling and Dijkstra are re-implemented here so a bug in
 * scripts/lib cannot cancel itself out. Thresholds are physical / topological plausibility bounds.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  splitPieces, buildGraph, onewayCode, exclusionReason, parseMaxspeed, normaliseRef, corridorLabels, trimToBox, weakComponents,
} from '../../scripts/lib/geo-roads.mjs';
import { clipLineToBBox, clipRingToBBox, joinChains, ringSignedArea, simplifyDP, closeChainsViaBox } from '../../scripts/lib/geo-geom.mjs';
import { buildSeaPolygon } from '../../scripts/lib/geo-coast.mjs';
import { rasterizeRings, rasterizeLineBuffer } from '../../scripts/lib/geo-grid.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GD = path.join(ROOT, 'public', 'geographic_data');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));

// ------------------------------------------------------------------ independent helpers
const R = 6371008.8;
const rad = Math.PI / 180;
function hav(lon1, lat1, lon2, lat2) {
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function inRing(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > y) !== (ring[j][1] > y) && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c;
  }
  return c;
}
const inPoly = (x, y, rings) => rings.reduce((a, r) => (inRing(x, y, r) ? !a : a), false);
const inGeom = (x, y, g) => (g.type === 'Polygon' ? inPoly(x, y, g.coordinates) : g.coordinates.some((p) => inPoly(x, y, p)));
const signedArea = (r) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) / 2;
/** plain O(E log V) Dijkstra on a directed adjacency list built here from roadgraph.json */
function dijkstra(adj, n, src, dst) {
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const prevE = new Int32Array(n).fill(-1);
  const heap = [[0, src]];
  dist[src] = 0;
  const up = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const down = (i) => { for (;;) { let m = i; const l = 2 * i + 1; const r = l + 1; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) return; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } };
  while (heap.length) {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) { heap[0] = last; down(0); }
    const [d, v] = top;
    if (d > dist[v]) continue;
    if (v === dst) break;
    for (const [w, c, e] of adj[v]) {
      if (d + c < dist[w]) { dist[w] = d + c; prev[w] = v; prevE[w] = e; heap.push([dist[w], w]); up(heap.length - 1); }
    }
  }
  if (!Number.isFinite(dist[dst])) return null;
  const edges = [];
  for (let v = dst; v !== src; v = prev[v]) edges.push(prevE[v]);
  return { dist: dist[dst], edges: edges.reverse() };
}

let region; let SIM; let dem; let elev; let roads; let graph; let inter; let coast; let sea; let water; let waterways; let bounds; let landuse; let urban; let surface; let landcover;
let parts;
const cellOf = (lon, lat) => Math.floor((dem.bbox.north - lat) / dem.dLat) * dem.cols + Math.floor((lon - dem.bbox.west) / dem.dLon);
function demAt(lon, lat) {
  const fx = (lon - dem.bbox.west) / dem.dLon - 0.5;
  const fy = (dem.bbox.north - lat) / dem.dLat - 0.5;
  const x0 = Math.max(0, Math.min(dem.cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(dem.rows - 1, Math.floor(fy)));
  const x1 = Math.min(dem.cols - 1, x0 + 1);
  const y1 = Math.min(dem.rows - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const v = (c, r) => elev[r * dem.cols + c];
  return (v(x0, y0) * (1 - tx) + v(x1, y0) * tx) * (1 - ty) + (v(x0, y1) * (1 - tx) + v(x1, y1) * tx) * ty;
}

beforeAll(() => {
  region = readJson(ROOT, 'config', 'region.json');
  SIM = region.regions.sim;
  dem = readJson(GD, 'terrain', 'dem.json');
  const b = fs.readFileSync(path.join(GD, 'terrain', 'dem.bin'));
  elev = new Float32Array(dem.cols * dem.rows);
  for (let i = 0; i < elev.length; i++) elev[i] = b.readFloatLE(i * 4);
  roads = readJson(GD, 'roads.geojson');
  graph = readJson(GD, 'roadgraph.json');
  inter = readJson(GD, 'intersections.geojson');
  coast = readJson(GD, 'coastline.geojson');
  sea = readJson(GD, 'sea.geojson');
  water = readJson(GD, 'waterBodies.geojson');
  waterways = readJson(GD, 'waterways.geojson');
  bounds = readJson(GD, 'boundaries.geojson');
  landuse = readJson(GD, 'landuse.geojson');
  urban = readJson(GD, 'urbanExtent.geojson');
  surface = new Uint8Array(fs.readFileSync(path.join(GD, 'terrain', 'surface_mask.bin')));
  landcover = new Uint8Array(fs.readFileSync(path.join(GD, 'terrain', 'landcover.bin')));
  parts = Object.fromEntries(['build-roads', 'build-geography', 'build-rasters'].map((n) => [n, readJson(ROOT, 'data-raw', 'parts', `${n}.json`)]));
});

// =================================================================== synthetic unit tests (lib)
describe('lib: road splitting / tags (synthetic)', () => {
  it('splits ways at shared nodes, endpoints and loops; never emits self-loops', () => {
    // cross: way 1 = a-b-c (horizontal), way 2 = d-b-e (vertical) → 4 edges meeting at b
    const P = { a: [0, 0], b: [1, 0], c: [2, 0], d: [1, -1], e: [1, 1], f: [3, 0], g: [3, 1], h: [2, 1] };
    const piece = (wayId, ids) => ({ wayId, nodes: ids, coords: ids.map((i) => P[String.fromCharCode(96 + i)]) });
    // node ids 1..8 ↔ a..h
    const e1 = splitPieces([piece(1, [1, 2, 3]), piece(2, [4, 2, 5])]);
    expect(e1.map((e) => `${e.wayId}:${e.k}:${e.nodes.join('-')}`)).toEqual(['1:0:1-2', '1:1:2-3', '2:0:4-2', '2:1:2-5']);
    // closed roundabout c-f-g-h-c touching way 1 only at c → split at c is an endpoint → loop split at middle vertex
    const e2 = splitPieces([piece(1, [1, 2, 3]), piece(3, [3, 6, 7, 8, 3])]);
    const loop = e2.filter((e) => e.wayId === 3);
    expect(loop.length).toBe(2);
    for (const e of loop) expect(e.nodes[0]).not.toBe(e.nodes[e.nodes.length - 1]);
    expect(loop[0].nodes[loop[0].nodes.length - 1]).toBe(loop[1].nodes[0]);
    // lollipop a-b-c-h-b : repeated node b splits the way
    const e3 = splitPieces([piece(5, [1, 2, 3, 8, 2])]);
    expect(e3.map((e) => e.nodes.join('-'))).toEqual(['1-2', '2-3', '3-8-2']);
    for (const e of e3) expect(e.nodes[0]).not.toBe(e.nodes[e.nodes.length - 1]);
    const g = buildGraph(e1);
    expect(g.nodeCount).toBe(5);
    expect(weakComponents(g.nodeCount, g.from, g.to).count).toBe(1);
  });

  it('normalises oneway, access and maxspeed per the documented rules', () => {
    expect(onewayCode({ highway: 'residential', oneway: 'yes' })).toBe(1);
    expect(onewayCode({ highway: 'residential', oneway: '-1' })).toBe(-1);
    expect(onewayCode({ highway: 'primary', junction: 'roundabout' })).toBe(1);
    expect(onewayCode({ highway: 'motorway' })).toBe(1);
    expect(onewayCode({ highway: 'motorway', oneway: 'no' })).toBe(0);
    expect(onewayCode({ highway: 'trunk' })).toBe(0);
    const cfg = { coreHighways: new Set(region.roads.coreHighways), simHighways: new Set(region.roads.simHighways), inCore: true };
    expect(exclusionReason({ highway: 'service', service: 'parking_aisle' }, cfg)).toMatch(/parking_aisle/);
    expect(exclusionReason({ highway: 'residential', access: 'private' }, cfg)).toMatch(/private/);
    expect(exclusionReason({ highway: 'residential', access: 'no', motor_vehicle: 'yes' }, cfg)).toBeNull();
    expect(exclusionReason({ highway: 'residential', access: 'yes', motor_vehicle: 'no' }, cfg)).toMatch(/motor_vehicle/);
    expect(exclusionReason({ highway: 'residential' }, { ...cfg, inCore: false })).toMatch(/outside regions.core/);
    expect(exclusionReason({ highway: 'primary' }, { ...cfg, inCore: false })).toBeNull();
    expect(exclusionReason({ highway: 'footway' }, cfg)).toMatch(/not drivable/);
    expect(parseMaxspeed('50')).toBe(50);
    expect(parseMaxspeed('30 mph')).toBe(48);
    expect(parseMaxspeed('IN:urban')).toBeNull();
    expect(normaliseRef('NH32')).toBe('NH 32');
    expect(normaliseRef('NH332A')).toBe('NH 332A');
    expect(normaliseRef('RC-4')).toBe('RC-4');
    expect(normaliseRef('SH203;MDR1')).toBe('SH 203');
    expect(corridorLabels([
      { tier: 1, ref: 'NH332A', name: 'East Coast Road', lengthM: 100 },
      { tier: 1, ref: 'NH332A', name: null, lengthM: 50 },
      { tier: 2, ref: 'NH32', name: 'Cuddalore Road', lengthM: 10 },
      { tier: 5, ref: null, name: 'Mission Street', lengthM: 10 },
    ])).toEqual(['East Coast Road (ECR)', 'East Coast Road (ECR)', 'NH 32', null]);
    const runs = trimToBox([1, 2, 3, 4, 5], [[0, 0], [1, 0], [5, 0], [1.5, 0], [1.6, 0]], { west: -0.5, south: -1, east: 2, north: 1 });
    expect(runs.map((r) => r.nodes)).toEqual([[1, 2], [4, 5]]);
  });
});

describe('lib: geometry / sea / raster (synthetic)', () => {
  const box = { west: 0, south: 0, east: 10, north: 10 };
  it('clips lines with interpolated box crossings', () => {
    const p = clipLineToBBox([[-5, 5], [5, 5], [15, 5]], box);
    expect(p).toEqual([[[0, 5], [5, 5], [10, 5]]]);
    const q = clipLineToBBox([[2, 2], [2, 12], [4, 12], [4, 2]], box);
    expect(q.length).toBe(2);
    const r = clipRingToBBox([[-5, -5], [5, -5], [5, 5], [-5, 5], [-5, -5]], box);
    expect(Math.abs(ringSignedArea(r))).toBeCloseTo(25, 9);
  });
  it('builds the sea on the RIGHT of a land-left coastline (south→north coast, sea east)', () => {
    const coastPiece = { coords: [[6, 0], [7, 5], [6.5, 10]], closed: false };
    const g = buildSeaPolygon([coastPiece], box);
    expect(g.type).toBe('Polygon');
    expect(inPoly(9, 5, g.coordinates)).toBe(true);
    expect(inPoly(2, 5, g.coordinates)).toBe(false);
    expect(signedArea(g.coordinates[0])).toBeGreaterThan(0); // RFC 7946 exterior CCW
    // reversed coastline (land on the east) → sea is the western part
    const g2 = buildSeaPolygon([{ coords: coastPiece.coords.slice().reverse(), closed: false }], box);
    expect(inPoly(2, 5, g2.coordinates)).toBe(true);
    expect(inPoly(9, 5, g2.coordinates)).toBe(false);
  });
  it('joins chains, re-closes rings via the clip box and simplifies without breaking closure', () => {
    const { closed } = joinChains([{ pts: [[0, 0], [1, 0]] }, { pts: [[1, 1], [1, 0]] }, { pts: [[1, 1], [0, 0]] }]);
    expect(closed.length).toBe(1);
    const rings = closeChainsViaBox([{ pts: [[11, 4], [5, 4], [5, 6], [11, 6]] }], box);
    expect(rings.length).toBe(1);
    expect(Math.abs(ringSignedArea(rings[0]))).toBeGreaterThan(11);
    const s = simplifyDP([[0, 0], [0.001, 0.0000001], [0.002, 0], [0.002, 0.002], [0, 0]], 1);
    expect(s.length).toBe(4);
  });
  it('rasterises polygons at cell centres and buffers lines', () => {
    const g = { west: 0, south: 0, east: 0.01, north: 0.01, cols: 10, rows: 10, dLon: 0.001, dLat: 0.001, size: 100 };
    const out = new Uint8Array(100);
    const n = rasterizeRings(g, [[[0.0021, 0.0021], [0.0059, 0.0021], [0.0059, 0.0059], [0.0021, 0.0059], [0.0021, 0.0021]]], out, 3);
    expect(n).toBe(16); // centres 0.0025 … 0.0055 lie inside [0.0021, 0.0059] → 4 × 4 cells
    expect(out[7 * 10 + 2]).toBe(3); // row 7 = lat centre 0.0025 (row 0 is north), col 2 = lon centre 0.0025
    expect(out[1 * 10 + 1]).toBe(0);
    const l = new Uint8Array(100);
    rasterizeLineBuffer(g, [[0.0005, 0.0095], [0.0095, 0.0095]], 60, l, 1);
    expect(l.slice(0, 10).every((v) => v === 1)).toBe(true); // row 0 fully covered
    expect(l.slice(20, 30).some((v) => v === 1)).toBe(false);
  });
});

// =================================================================== real roads + graph
describe('roads.geojson + roadgraph.json (REAL OSM network)', () => {
  it('feature i == edge i, exact property set, consistent endpoints', () => {
    const E = graph.edgeCount;
    expect(roads.features.length).toBe(E);
    expect(graph.edges.id.length).toBe(E);
    for (const k of ['from', 'to', 'lengthM', 'speedKph', 'tier', 'oneway', 'bridge']) expect(graph.edges[k].length).toBe(E);
    for (const k of ['id', 'lon', 'lat', 'elev']) expect(graph.nodes[k].length).toBe(graph.nodeCount);
    const want = ['id', 'wayId', 'name', 'ref', 'highway', 'roadClass', 'tier', 'oneway', 'bridge', 'tunnel', 'layer', 'lanes', 'maxspeedKph', 'surface', 'speedKph', 'lengthM', 'fromNode', 'toNode', 'coastal', 'corridor'];
    const tierOf = { motorway: 1, trunk: 1, primary: 2, secondary: 3, tertiary: 4, local: 5, service: 5 };
    let prevTier = 0;
    for (let i = 0; i < E; i++) {
      const f = roads.features[i];
      const p = f.properties;
      expect(Object.keys(p)).toEqual(want);
      expect(f.id).toBe(p.id);
      expect(p.id).toBe(graph.edges.id[i]);
      expect(p.id).toBe(`w${p.wayId}:${p.id.split(':')[1]}`);
      expect(tierOf[p.roadClass]).toBe(p.tier);
      expect(graph.edges.tier[i]).toBe(p.tier);
      expect(p.tier).toBeGreaterThanOrEqual(prevTier); // major roads first
      prevTier = p.tier;
      expect([0, 1]).toContain(p.oneway);
      expect(graph.edges.oneway[i]).toBe(p.oneway);
      expect(graph.edges.bridge[i]).toBe(p.bridge ? 1 : 0);
      expect(p.speedKph).toBeGreaterThan(0);
      const c = f.geometry.coordinates;
      expect(f.geometry.type).toBe('LineString');
      expect(c.length).toBeGreaterThanOrEqual(2);
      const a = graph.edges.from[i];
      const b = graph.edges.to[i];
      expect(a).not.toBe(b); // no self loops
      expect(graph.nodes.id[a]).toBe(p.fromNode);
      expect(graph.nodes.id[b]).toBe(p.toNode);
      expect(c[0]).toEqual([graph.nodes.lon[a], graph.nodes.lat[a]]);
      expect(c[c.length - 1]).toEqual([graph.nodes.lon[b], graph.nodes.lat[b]]);
      let len = 0;
      for (let k = 1; k < c.length; k++) len += hav(c[k - 1][0], c[k - 1][1], c[k][0], c[k][1]);
      expect(Math.abs(len - p.lengthM)).toBeLessThan(0.5 + 1e-4 * len);
      for (const [x, y] of c) {
        expect(x >= SIM.west && x <= SIM.east && y >= SIM.south && y <= SIM.north).toBe(true);
        expect(Math.round(x * 1e6) / 1e6).toBe(x);
      }
    }
    expect(new Set(graph.edges.id).size).toBe(E);
    expect(new Set(graph.nodes.id).size).toBe(graph.nodeCount);
  });

  it('graph statistics: one dominant component, no fragment < 5 edges, mostly two-way, real road lengths', () => {
    const n = graph.nodeCount;
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    graph.edges.from.forEach((a, i) => { const ra = find(a); const rb = find(graph.edges.to[i]); if (ra !== rb) parent[ra] = rb; });
    const sizes = new Map();
    graph.edges.from.forEach((a) => { const r = find(a); sizes.set(r, (sizes.get(r) || 0) + 1); });
    const s = [...sizes.values()].sort((x, y) => y - x);
    expect(Math.min(...s)).toBeGreaterThanOrEqual(5);
    expect(s[0] / graph.edgeCount).toBeGreaterThan(0.99);
    const km = {};
    let total = 0;
    let two = 0;
    graph.edges.lengthM.forEach((L, i) => { km[graph.edges.tier[i]] = (km[graph.edges.tier[i]] || 0) + L / 1000; total += L / 1000; if (!graph.edges.oneway[i]) two++; });
    const twoShare = two / graph.edgeCount;
    expect(graph.nodeCount).toBeGreaterThan(10000);
    expect(graph.edgeCount).toBeGreaterThan(15000);
    expect(twoShare).toBeGreaterThan(0.8);
    expect(twoShare).toBeLessThan(1);
    expect(km[1]).toBeGreaterThan(50); // NH 32 / NH 332 / ECR trunk corridors
    expect(km[5]).toBeGreaterThan(km[4]); // local streets dominate in the core
    expect(total).toBeGreaterThan(1500);
    expect(total).toBeLessThan(4000);
    for (const z of graph.nodes.elev) { expect(Number.isFinite(z)).toBe(true); expect(z).toBeGreaterThan(-20); expect(z).toBeLessThan(120); }
    console.info(`[geo.test] graph: ${graph.nodeCount} nodes, ${graph.edgeCount} edges, ${s.length} weak components (largest ${s[0]} edges), two-way ${(twoShare * 100).toFixed(1)} %, km by tier ${JSON.stringify(Object.fromEntries(Object.entries(km).map(([k, v]) => [k, Math.round(v * 10) / 10])))}, total ${total.toFixed(1)} km`);
  });

  it('routing smoke test JIPMER → Government General Hospital follows real roads (1.1–1.8 × straight line), both directions', () => {
    const n = graph.nodeCount;
    const adj = Array.from({ length: n }, () => []);
    graph.edges.from.forEach((a, i) => {
      const b = graph.edges.to[i];
      adj[a].push([b, graph.edges.lengthM[i], i]);
      if (!graph.edges.oneway[i]) adj[b].push([a, graph.edges.lengthM[i], i]);
    });
    const nearest = (lon, lat) => {
      let best = -1; let bd = Infinity;
      for (let k = 0; k < n; k++) { const d = hav(lon, lat, graph.nodes.lon[k], graph.nodes.lat[k]); if (d < bd) { bd = d; best = k; } }
      return [best, bd];
    };
    const [A, dA] = nearest(79.8009, 11.9512); // JIPMER
    const [B, dB] = nearest(79.8325, 11.9319); // IGGGH (OSM way 334271509)
    expect(dA).toBeLessThan(300);
    expect(dB).toBeLessThan(300);
    const straight = hav(graph.nodes.lon[A], graph.nodes.lat[A], graph.nodes.lon[B], graph.nodes.lat[B]);
    for (const [s, t] of [[A, B], [B, A]]) {
      const p = dijkstra(adj, n, s, t);
      expect(p).not.toBeNull();
      const ratio = p.dist / straight;
      expect(ratio).toBeGreaterThan(1.1);
      expect(ratio).toBeLessThan(1.8);
      // path is contiguous and every edge is traversed in an allowed direction
      let cur = s;
      for (const e of p.edges) {
        const a = graph.edges.from[e];
        const b = graph.edges.to[e];
        if (a === cur) cur = b;
        else { expect(b).toBe(cur); expect(graph.edges.oneway[e]).toBe(0); cur = a; }
      }
      expect(cur).toBe(t);
      if (s === A) console.info(`[geo.test] JIPMER→GGH: path ${(p.dist / 1000).toFixed(2)} km vs straight ${(straight / 1000).toFixed(2)} km = ${ratio.toFixed(3)}× over ${p.edges.length} edges`);
    }
  });

  it('real corridors, bridges and coastal roads are present and correctly flagged', () => {
    const corr = new Set(roads.features.map((f) => f.properties.corridor).filter(Boolean));
    for (const c of ['NH 32', 'NH 332', 'East Coast Road (ECR)']) expect(corr.has(c)).toBe(true);
    expect(roads.features.some((f) => f.properties.bridge)).toBe(true);
    const goubert = roads.features.filter((f) => /Goubert Avenue/.test(f.properties.name || ''));
    expect(goubert.length).toBeGreaterThan(0);
    expect(goubert.every((f) => f.properties.coastal)).toBe(true); // the seafront promenade road
    // coastal flag consistency: a coastal edge has a vertex ≤ 400 m from the coastline, a non-coastal one none
    const segs = coast.features.flatMap((f) => f.geometry.coordinates);
    const near = (x, y) => {
      for (let i = 1; i < segs.length; i++) {
        if (hav(x, y, segs[i][0], segs[i][1]) < 400) return true;
      }
      return false;
    };
    const sample = roads.features.filter((_, i) => i % 97 === 0);
    for (const f of sample) {
      const anyNear = f.geometry.coordinates.some(([x, y]) => near(x, y));
      if (anyNear) expect(f.properties.coastal).toBe(true); // vertex-to-vertex ≤ 400 m implies ≤ 400 m to the line
    }
    for (const f of roads.features) if (f.properties.tier > 3) expect(f.properties.corridor).toBeNull();
  });

  it('intersections: degree ≥ 3, nodeIdx consistent with the graph', () => {
    const deg = new Int32Array(graph.nodeCount);
    graph.edges.from.forEach((a, i) => { deg[a]++; deg[graph.edges.to[i]]++; });
    expect(inter.features.length).toBe([...deg].filter((d) => d >= 3).length);
    for (const f of inter.features) {
      const p = f.properties;
      expect(p.degree).toBeGreaterThanOrEqual(3);
      expect(deg[p.nodeIdx]).toBe(p.degree);
      expect(graph.nodes.id[p.nodeIdx]).toBe(p.id);
      expect(f.geometry.coordinates).toEqual([graph.nodes.lon[p.nodeIdx], graph.nodes.lat[p.nodeIdx]]);
      expect(typeof p.signals).toBe('boolean');
      expect(p.maxTier).toBeGreaterThanOrEqual(1);
      expect(p.maxTier).toBeLessThanOrEqual(5);
    }
  });
});

// =================================================================== real coastline / sea / water / admin
describe('coastline + sea (REAL OSM coastline, verified with the DEM)', () => {
  it('coastline lies in the sim bbox and has land on the LEFT (DEM higher on the left)', () => {
    expect(coast.features.length).toBeGreaterThan(0);
    let l = 0; let r = 0; let n = 0;
    for (const f of coast.features) {
      const c = f.geometry.coordinates;
      for (const [x, y] of c) expect(x >= SIM.west - 1e-9 && x <= SIM.east + 1e-9 && y >= SIM.south - 1e-9 && y <= SIM.north + 1e-9).toBe(true);
      for (let i = 1; i < c.length; i += 3) {
        const dx = (c[i][0] - c[i - 1][0]) * Math.cos(c[i][1] * rad);
        const dy = c[i][1] - c[i - 1][1];
        const len = Math.hypot(dx, dy);
        if (!len) continue;
        const off = 0.004; // ≈ 440 m
        const mx = (c[i][0] + c[i - 1][0]) / 2; const my = (c[i][1] + c[i - 1][1]) / 2;
        l += demAt(mx - (dy / len) * off / Math.cos(my * rad), my + (dx / len) * off);
        r += demAt(mx + (dy / len) * off / Math.cos(my * rad), my - (dx / len) * off);
        n++;
      }
    }
    expect(n).toBeGreaterThan(30);
    expect(l / n - r / n).toBeGreaterThan(3);
  });

  it('sea polygon point tests and area (RFC 7946 winding)', () => {
    const g = sea.features[0].geometry;
    expect(inGeom(79.90, 11.93, g)).toBe(true);
    expect(inGeom(79.8009, 11.9512, g)).toBe(false); // JIPMER
    expect(inGeom(79.8083, 11.9416, g)).toBe(false); // study centre
    expect(inGeom(79.63, 11.92, g)).toBe(false);
    expect(inGeom(79.8325, 11.9319, g)).toBe(false); // IGGGH on the coast is land
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const p of polys) expect(signedArea(p[0])).toBeGreaterThan(0);
    const frac = sea.features[0].properties.areaKm2 / ((SIM.east - SIM.west) * 111.32 * Math.cos(11.94 * rad) * (SIM.north - SIM.south) * 110.574);
    expect(frac).toBeGreaterThan(0.15);
    expect(frac).toBeLessThan(0.35);
  });

  it('water bodies, waterways, boundaries, landuse and urban extent are real, typed and inside the bbox', () => {
    const wk = new Set(['lake', 'lagoon', 'pond', 'reservoir', 'river', 'canal', 'wetland', 'tank']);
    for (const f of water.features) { expect(wk.has(f.properties.kind)).toBe(true); expect(typeof f.properties.permanent).toBe('boolean'); }
    const ousteri = water.features.find((f) => /usteri/i.test(f.properties.name || ''));
    expect(ousteri).toBeTruthy();
    expect(ousteri.properties.areaM2).toBeGreaterThan(4e6);
    const vk = new Set(['river', 'canal', 'stream', 'drain']);
    for (const f of waterways.features) expect(vk.has(f.properties.kind)).toBe(true);
    expect(waterways.features.some((f) => f.properties.kind === 'river')).toBe(true);
    const ut = bounds.features.filter((f) => f.properties.adminLevel === 4 && f.properties.name === 'Puducherry');
    expect(ut.length).toBeGreaterThan(0);
    expect(bounds.features.some((f) => f.properties.part === 'area' && f.properties.name === 'Puducherry Taluk')).toBe(true);
    const lc = new Set(['residential', 'commercial', 'industrial', 'institutional', 'retail', 'farmland', 'forest', 'recreation', 'cemetery', 'military', 'other']);
    for (const f of landuse.features) {
      expect(lc.has(f.properties.class)).toBe(true);
      expect(f.geometry.type).toBe('Polygon');
      for (const [x, y] of f.geometry.coordinates[0]) expect(x >= SIM.west - 1e-6 && x <= SIM.east + 1e-6 && y >= SIM.south - 1e-6 && y <= SIM.north + 1e-6).toBe(true);
    }
    const city = urban.features[0];
    expect(city.properties.classification).toBe('ESTIMATED');
    expect(inGeom(79.83, 11.934, city.geometry)).toBe(true); // Puducherry city place node
    expect(inGeom(79.8083, 11.9416, city.geometry)).toBe(true); // study centre (Ozhukarai/Thilaspet)
    expect(city.properties.areaKm2).toBeGreaterThan(20);
    expect(urban.features.every((f) => !inGeom(79.90, 11.93, f.geometry))).toBe(true);
  });
});

// =================================================================== rasters
describe('surface_mask.bin + landcover.bin (canonical grid)', () => {
  it('surface mask: size, codes, sea fraction, point tests, DEM agreement, coast position', () => {
    expect(surface.length).toBe(dem.cols * dem.rows);
    let sea = 0; let inland = 0; let demNeg = 0; let both = 0; let badCode = 0;
    for (let i = 0; i < surface.length; i++) {
      if (surface[i] > 2) badCode++;
      if (surface[i] === 1) sea++;
      if (surface[i] === 2) inland++;
      if (elev[i] < 0) { demNeg++; if (surface[i] === 1) both++; }
    }
    expect(badCode).toBe(0);
    const frac = sea / surface.length;
    expect(parts['build-rasters'].demBlocks.surface.stats.histogram).toEqual({ land: surface.length - sea - inland, sea, inlandWater: inland });
    expect(frac).toBeGreaterThan(0.18);
    expect(frac).toBeLessThan(0.32);
    expect(both / demNeg).toBeGreaterThan(0.97);
    expect(inland).toBeGreaterThan(5000);
    expect(surface[cellOf(79.90, 11.93)]).toBe(1);
    expect(surface[cellOf(79.8009, 11.9512)]).toBe(0);
    expect(surface[cellOf(79.8083, 11.9416)]).toBe(0);
    expect(surface[cellOf(79.63, 11.92)]).toBe(0);
    expect(surface[cellOf(79.75, 11.957)]).toBe(2); // Ousteri lake
    // walk the study latitude west→east: coast between 79.82 and 79.85, sea continuous to the east edge
    const row = Math.floor((dem.bbox.north - 11.9416) / dem.dLat);
    let first = -1;
    for (let c = 0; c < dem.cols; c++) if (surface[row * dem.cols + c] === 1) { first = c; break; }
    const coastLon = dem.bbox.west + first * dem.dLon;
    expect(coastLon).toBeGreaterThan(79.82);
    expect(coastLon).toBeLessThan(79.85);
    for (let c = first; c < dem.cols; c++) expect(surface[row * dem.cols + c]).toBe(1);
    console.info(`[geo.test] surface mask: sea ${(frac * 100).toFixed(2)} %, inland water ${inland} cells, DEM<0 cells inside sea ${(100 * both / demNeg).toFixed(1)} %, coast at ${coastLon.toFixed(4)}E on 11.9416N`);
  });

  it('landcover: legend codes only, mapped classes present, sea cells unmapped', () => {
    expect(landcover.length).toBe(dem.cols * dem.rows);
    const h = new Array(8).fill(0);
    let badCode = 0; let mappedSea = 0;
    for (let i = 0; i < landcover.length; i++) {
      if (landcover[i] > 7) { badCode++; continue; }
      h[landcover[i]]++;
      if (surface[i] === 1 && landcover[i] !== 0) mappedSea++;
    }
    expect(badCode).toBe(0);
    expect(mappedSea).toBe(0);
    for (const k of [1, 2, 3, 4, 5, 6, 7]) expect(h[k]).toBeGreaterThan(0);
    // hospital campuses are OSM amenity=hospital areas (no landuse tag) → institutional/public (3)
    expect(landcover[cellOf(79.8009, 11.9512)]).toBe(3); // JIPMER campus
    expect(landcover[cellOf(79.8325, 11.9319)]).toBe(3); // Government General Hospital
    // the fragment's histogram describes exactly this raster
    const stats = parts['build-rasters'].demBlocks.landcover.stats;
    const legend = parts['build-rasters'].demBlocks.landcover.legend;
    for (const [code, label] of Object.entries(legend)) expect(stats[label].cells).toBe(h[Number(code)]);
    console.info(`[geo.test] landcover histogram ${JSON.stringify(h)}`);
  });
});

// =================================================================== metadata fragments
describe('metadata fragments (data-raw/parts, ARCHITECTURE 5.7b)', () => {
  it('every dataset entry is complete, counts match, every property is classified', () => {
    const actual = { roads, intersections: inter, coastline: coast, sea, waterBodies: water, waterways, boundaries: bounds, landuse, urbanExtent: urban };
    const req = ['file', 'kind', 'classification', 'fieldClassification', 'source', 'license', 'fetchedAt', 'featureCount', 'bbox', 'notes'];
    const ids = [];
    for (const p of ['build-roads', 'build-geography']) {
      for (const [id, d] of Object.entries(parts[p].datasets)) {
        ids.push(id);
        for (const k of req) expect(d[k], `${id}.${k}`).toBeDefined();
        expect(['REAL', 'ESTIMATED', 'SIMULATED', 'CONFIGURED']).toContain(d.classification);
        expect(fs.existsSync(path.join(GD, d.file))).toBe(true);
        if (actual[id]) {
          expect(d.featureCount).toBe(actual[id].features.length);
          const props = new Set(actual[id].features.flatMap((f) => Object.keys(f.properties)));
          for (const k of props) expect(d.fieldClassification[k], `${id}.fieldClassification.${k}`).toBeDefined();
        }
      }
    }
    expect(ids.sort()).toEqual(['boundaries', 'coastline', 'intersections', 'landuse', 'roadgraph', 'roads', 'sea', 'urbanExtent', 'waterBodies', 'waterways']);
    expect(parts['build-roads'].datasets.roadgraph.featureCount).toBe(graph.edgeCount);
    expect(parts['build-geography'].datasets.urbanExtent.classification).toBe('ESTIMATED');
    const blocks = parts['build-rasters'].demBlocks;
    expect(blocks.surface.file).toBe('terrain/surface_mask.bin');
    expect(blocks.surface.legend).toEqual({ 0: 'land', 1: 'sea', 2: 'inland water' });
    expect(blocks.landcover.file).toBe('terrain/landcover.bin');
    expect(Object.keys(blocks.landcover.legend).length).toBe(8);
  });
});
