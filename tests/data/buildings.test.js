/**
 * DATA-BUILD-BUILDINGS tests — synthetic unit tests of scripts/lib/bld-*.mjs plus checks of the REAL baked outputs:
 * public/geographic_data/buildings/** (index + chunks), terrain/population_density.bin,
 * simulation_config/population.json and data-raw/parts/build-buildings.json, cross-checked against the raw Overpass
 * responses in data-raw/overpass (REAL vs ESTIMATED honesty).
 *
 *   npx vitest run tests/data/buildings.test.js
 *
 * Independence: area, centroid, point-in-ring, haversine and the population rasterisation are re-implemented here,
 * so a bug in scripts/lib cannot cancel itself out.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseHeightM, parseLevels, typeFromTags, typeFromName, inferType, TYPES,
} from '../../scripts/lib/bld-classify.mjs';
import { simplifyFootprint, footprintOrientation, assembleRings, ringAreaM2 } from '../../scripts/lib/bld-geom.mjs';
import { estimateHeight, hashUnit, HEIGHT_MODEL } from '../../scripts/lib/bld-height.mjs';
import { applyPopulationModel, OCCUPANCY } from '../../scripts/lib/bld-population.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GD = path.join(ROOT, 'public', 'geographic_data');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));

// ------------------------------------------------------------------ independent helpers
const RAD = Math.PI / 180;
const R = 6371008.8;
const hav = (lon1, lat1, lon2, lat2) => {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
/** planar m² with the ARCHITECTURE 3 metric about the ring's mean latitude */
const areaM2 = (ring) => {
  const lat0 = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  const kx = 111320 * Math.cos(lat0 * RAD);
  let s = 0;
  for (let i = 0; i + 1 < ring.length; i++) s += ring[i][0] * kx * ring[i + 1][1] * 110574 - ring[i + 1][0] * kx * ring[i][1] * 110574;
  return Math.abs(s) / 2;
};
const signedDeg = (ring) => {
  let s = 0;
  for (let i = 0; i + 1 < ring.length; i++) s += (ring[i][0] - ring[0][0]) * (ring[i + 1][1] - ring[0][1]) - (ring[i + 1][0] - ring[0][0]) * (ring[i][1] - ring[0][1]);
  return s / 2;
};
const centroidOf = (ring) => {
  const x0 = ring[0][0];
  const y0 = ring[0][1];
  let a = 0; let cx = 0; let cy = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const x1 = ring[i][0] - x0; const y1 = ring[i][1] - y0; const x2 = ring[i + 1][0] - x0; const y2 = ring[i + 1][1] - y0;
    const c = x1 * y2 - x2 * y1;
    a += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c;
  }
  return [x0 + cx / (3 * a), y0 + cy / (3 * a)];
};
const inBox = (b, lon, lat) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
/** metre offsets → lon/lat ring around (79.81, 11.94) */
const ringFromMeters = (pts, lon0 = 79.81, lat0 = 11.94) => {
  const kx = 111320 * Math.cos(lat0 * RAD);
  return pts.map(([x, y]) => [lon0 + x / kx, lat0 + y / 110574]);
};

// ================================================================== unit tests (synthetic)
describe('bld-classify: tags → type / height / levels', () => {
  it('parses OSM height values with units, decimals and lists', () => {
    expect(parseHeightM('12')).toBe(12);
    expect(parseHeightM('12 m')).toBe(12);
    expect(parseHeightM('12m')).toBe(12);
    expect(parseHeightM('12,5')).toBe(12.5);
    expect(parseHeightM('40 ft')).toBeCloseTo(12.192, 3);
    expect(parseHeightM("40'")).toBeCloseTo(12.192, 3);
    expect(parseHeightM('8;10')).toBe(10);
    expect(parseHeightM('abc')).toBeNull();
    expect(parseHeightM('0')).toBeNull();
    expect(parseHeightM(undefined)).toBeNull();
  });
  it('parses building:levels (max of lists; 0 and junk are untagged)', () => {
    expect(parseLevels('3')).toBe(3);
    expect(parseLevels('3;4')).toBe(4);
    expect(parseLevels('2.5')).toBe(2.5);
    expect(parseLevels('0')).toBeNull();
    expect(parseLevels('G+1')).toBeNull();
  });
  it('maps building / amenity tags to the 5.4 enum with the right typeSource', () => {
    expect(typeFromTags({ building: 'house' })).toEqual({ type: 'residential', typeSource: 'osm:building' });
    expect(typeFromTags({ building: 'hospital;yes' })).toEqual({ type: 'healthcare', typeSource: 'osm:building' });
    expect(typeFromTags({ building: 'yes', amenity: 'place_of_worship' })).toEqual({ type: 'religious', typeSource: 'osm:amenity' });
    expect(typeFromTags({ building: 'yes', office: 'educational_institution' })).toEqual({ type: 'education', typeSource: 'osm:amenity' });
    expect(typeFromTags({ building: 'yes', shop: 'bakery' })).toEqual({ type: 'commercial', typeSource: 'osm:amenity' });
    expect(typeFromTags({ building: 'yes' })).toBeNull();
    for (const t of ['residential', 'commercial', 'industrial', 'public', 'institutional', 'religious', 'education', 'healthcare', 'utility', 'agricultural', 'other']) {
      expect(TYPES).toContain(t);
    }
  });
  it('infers types from name keywords, landuse and size only as documented', () => {
    expect(typeFromName('Girls Hostel, IGMCRI')).toBe('residential');
    expect(typeFromName('Sri Varadaraja Perumal Temple')).toBe('religious');
    expect(typeFromName(null)).toBeNull();
    expect(inferType(10, null)).toBe('utility');
    expect(inferType(120, null)).toBe('residential');
    expect(inferType(5000, null)).toBe('other');
    expect(inferType(120, 'commercial')).toBe('commercial');
    expect(inferType(100, 'farmland')).toBe('residential');
    expect(inferType(800, 'farmland')).toBe('agricultural');
  });
});

describe('bld-geom: simplification, orientation, ring assembly', () => {
  it('drops collinear vertices, closes and orients CCW', () => {
    const cw = ringFromMeters([[0, 0], [0, 5], [0, 10], [10, 10], [20, 10], [20, 0], [10, 0], [0, 0]]); // clockwise
    const s = simplifyFootprint(cw);
    expect(s.ring).not.toBeNull();
    expect(s.ring.length).toBe(5);
    expect(s.ring[0]).toEqual(s.ring[s.ring.length - 1]);
    expect(signedDeg(s.ring)).toBeGreaterThan(0);
    expect(Math.abs(ringAreaM2(s.ring) - 200)).toBeLessThan(2); // 6-decimal rounding moves vertices by <= 0.06 m
  });
  it('caps vertex count at 40 for a dense near-circle', () => {
    const pts = [];
    for (let i = 0; i < 200; i++) pts.push([30 * Math.cos((2 * Math.PI * i) / 200), 30 * Math.sin((2 * Math.PI * i) / 200)]);
    pts.push(pts[0]);
    const s = simplifyFootprint(ringFromMeters(pts));
    expect(s.ring.length - 1).toBeLessThanOrEqual(40);
    expect(ringAreaM2(s.ring)).toBeGreaterThan(0.95 * Math.PI * 900);
  });
  it('rejects degenerate rings', () => {
    expect(simplifyFootprint(ringFromMeters([[0, 0], [10, 0], [0, 0]])).ring).toBeNull();
  });
  it('reports the long-axis azimuth (deg clockwise from north, [0,180))', () => {
    const ew = ringFromMeters([[0, 0], [40, 0], [40, 10], [0, 10], [0, 0]]);
    const ns = ringFromMeters([[0, 0], [10, 0], [10, 40], [0, 40], [0, 0]]);
    expect(footprintOrientation(ew).orientationDeg).toBeCloseTo(90, 1);
    const n = footprintOrientation(ns).orientationDeg;
    expect(Math.min(n, 180 - n)).toBeLessThan(0.1);
    const a = 30 * RAD; // long axis rotated 30° clockwise from north
    const rot = ([x, y]) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
    const r30 = ringFromMeters([[0, 0], [10, 0], [10, 40], [0, 40], [0, 0]].map(rot));
    expect(footprintOrientation(r30).orientationDeg).toBeCloseTo(30, 0);
  });
  it('joins open multipolygon member ways into a closed ring', () => {
    const { rings, unclosed } = assembleRings([[[0, 0], [1, 0], [1, 1]], [[0, 0], [0, 1], [1, 1]]]);
    expect(unclosed).toBe(0);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
  });
});

describe('bld-height: estimated height model', () => {
  it('is deterministic, within the clamp, and varies across ids', () => {
    const hs = new Set();
    for (let i = 0; i < 400; i++) {
      const b = { id: `w${1000 + i}`, type: 'residential', areaM2: 50 + (i % 20) * 30, coverage: (i % 5) * 0.1, osmBuilding: 'yes' };
      const a = estimateHeight(b);
      expect(estimateHeight(b)).toEqual(a);
      expect(a.height).toBeGreaterThanOrEqual(HEIGHT_MODEL.clampM[0]);
      expect(a.height).toBeLessThanOrEqual(HEIGHT_MODEL.clampM[1]);
      hs.add(a.height);
    }
    expect(hs.size).toBeGreaterThan(20);
    expect(hashUnit('w1', 'floors')).toBe(hashUnit('w1', 'floors'));
    expect(hashUnit('w1', 'floors')).not.toBe(hashUnit('w2', 'floors'));
  });
  it('keeps huge footprints low and tiny ones single-storey', () => {
    for (let i = 0; i < 50; i++) {
      expect(estimateHeight({ id: `w${i}`, type: 'commercial', areaM2: 50000, coverage: 0.5, osmBuilding: 'yes' }).floors).toBeLessThanOrEqual(3);
      expect(estimateHeight({ id: `w${i}`, type: 'residential', areaM2: 20, coverage: 0.5, osmBuilding: 'yes' }).floors).toBe(1);
    }
  });
});

describe('bld-population: scaling and rounding', () => {
  const core = { west: 0, south: 0, east: 1, north: 1 };
  const mk = (id, type, areaM2, height, lon) => ({ properties: { id, type, areaM2, levels: null, height, heightSource: 'estimated', centroid: [lon, 0.5] } });
  it('hits the core target exactly, gives utility 0, and is input-order independent', () => {
    const feats = [];
    for (let i = 0; i < 300; i++) {
      const type = ['residential', 'commercial', 'utility', 'education'][i % 4];
      feats.push(mk(`w${i + 1}`, type, 40 + ((i * 37) % 400), 4.2 + (i % 3) * 3.2, i < 280 ? 0.5 : 1.5));
    }
    const res = applyPopulationModel(feats, core, 12345.6);
    expect(res.coreTotal).toBeCloseTo(12345.6, 6);
    const coreSum = feats.filter((f) => f.properties.centroid[0] <= 1).reduce((a, f) => a + Math.round(f.properties.popEst * 10), 0);
    expect(coreSum).toBe(123456);
    expect(feats.filter((f) => f.properties.type === 'utility').every((f) => f.properties.popEst === 0)).toBe(true);
    expect(feats.every((f) => f.properties.popEst >= 0 && Math.abs(f.properties.popEst * 10 - Math.round(f.properties.popEst * 10)) < 1e-9)).toBe(true);
    const before = new Map(feats.map((f) => [f.properties.id, f.properties.popEst]));
    const shuffled = feats.slice().reverse().map((f) => ({ properties: { ...f.properties, popEst: 0 } }));
    applyPopulationModel(shuffled, core, 12345.6);
    expect(shuffled.every((f) => f.properties.popEst === before.get(f.properties.id))).toBe(true);
    expect(OCCUPANCY.residential).toBeGreaterThan(OCCUPANCY.commercial);
  });
});

// ================================================================== baked REAL outputs
describe('baked buildings dataset (public/geographic_data/buildings)', () => {
  let region; let index; let features; let byChunk; let dem; let raw; let hospitals;
  beforeAll(() => {
    region = readJson(ROOT, 'config', 'region.json');
    index = readJson(GD, 'buildings', 'index.json');
    dem = readJson(GD, 'terrain', 'dem.json');
    hospitals = readJson(GD, 'hospitals.geojson').features.filter((f) => f.properties.curatedKey);
    features = [];
    byChunk = [];
    for (const c of index.chunks) {
      const fc = readJson(GD, c.file);
      byChunk.push({ meta: c, fc });
      for (const f of fc.features) features.push(f);
    }
    // raw OSM tags by id (dedupe across tiles) for the honesty cross-check
    raw = new Map();
    const fm = readJson(ROOT, 'data-raw', 'fetch-manifest.json');
    for (const file of fm.datasets.buildings.files) {
      for (const e of readJson(ROOT, 'data-raw', file).elements) raw.set(`${e.type === 'way' ? 'w' : 'r'}${e.id}`, e.tags || {});
    }
  });

  it('index.json lists every chunk file and the totals add up', () => {
    expect(index.chunkDeg).toBe(region.buildings.chunkDeg);
    expect(index.total).toBe(features.length);
    expect(index.chunks.reduce((a, c) => a + c.count, 0)).toBe(index.total);
    for (const { meta, fc } of byChunk) {
      expect(meta.file).toMatch(/^buildings\/c_\d+_\d+(_[0-3]+)?\.geojson$/);
      expect(meta.file).toBe(`buildings/c_${meta.id}.geojson`);
      expect(fc.features).toHaveLength(meta.count);
      const [w, s, e, n] = meta.bbox;
      const outside = fc.features.filter((f) => f.geometry.coordinates[0].some((p) => !(p[0] >= w - 1e-9 && p[0] <= e + 1e-9 && p[1] >= s - 1e-9 && p[1] <= n + 1e-9)));
      expect(outside.map((f) => f.id), meta.id).toEqual([]);
    }
    expect(index.heightModel.classification).toBe('ESTIMATED');
    expect(index.heightModel.floorHeightM).toBe(3.2);
    expect(index.stats.byHeightSource).toBeTruthy();
  });

  it('has the expected order of magnitude of REAL footprints (≈34 000 in core, ARCHITECTURE 4)', () => {
    expect(features.length).toBeGreaterThan(30000);
    expect(features.length).toBeLessThan(40000);
  });

  it('chunks are keyed by centroid cell and stay small', () => {
    const sim = region.regions.sim;
    for (const { meta, fc } of byChunk) {
      const [cx, cy] = meta.cell;
      expect(meta.id.startsWith(`${cx}_${cy}`)).toBe(true);
      const [cw, cs, ce, cn] = meta.cellBBox;
      const wrong = fc.features.filter((f) => {
        const [lon, lat] = f.properties.centroid;
        return Math.floor((lon - sim.west) / region.buildings.chunkDeg + 1e-9) !== cx
          || Math.floor((lat - sim.south) / region.buildings.chunkDeg + 1e-9) !== cy
          || !(lon >= cw - 1e-6 && lon <= ce + 1e-6 && lat >= cs - 1e-6 && lat <= cn + 1e-6);
      });
      expect(wrong.map((f) => f.id), meta.id).toEqual([]);
      expect(fs.statSync(path.join(GD, meta.file)).size).toBeLessThan(450 * 1024);
    }
  });

  it('every feature follows the 5.4 property contract and geometry rules', () => {
    const ids = new Set();
    const HS = ['osm:height', 'osm:levels', 'estimated'];
    const TS = ['osm:building', 'osm:amenity', 'inferred'];
    const bad = [];
    const check = (ok, f, what) => { if (!ok && bad.length < 20) bad.push(f.id + ': ' + what); };
    for (const f of features) {
      const p = f.properties;
      check(f.type === 'Feature' && f.id === p.id && /^[wr]\d+$/.test(p.id) && !ids.has(p.id), f, 'id');
      ids.add(p.id);
      check(TYPES.includes(p.type) && TS.includes(p.typeSource) && HS.includes(p.heightSource), f, 'enums');
      check(['osmBuilding', 'name', 'levels', 'facilityId', 'popEst', 'areaM2', 'centroid', 'orientationDeg', 'height'].every((k) => k in p), f, 'property names');
      check(Number.isFinite(p.height) && p.height > 0, f, 'height');
      check(p.orientationDeg >= 0 && p.orientationDeg < 180, f, 'orientation');
      check(f.geometry.type === 'Polygon' && f.geometry.coordinates.length === 1, f, 'outer ring only');
      const ring = f.geometry.coordinates[0];
      check(ring.length >= 4 && ring.length - 1 <= 40, f, 'vertex count ' + (ring.length - 1));
      check(ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1], f, 'closed');
      check(signedDeg(ring) > 0, f, 'CCW (RFC 7946)');
      check(new Set(ring.slice(0, -1).map((q) => q.join(','))).size >= 3, f, '>= 3 distinct vertices');
      check(ring.every((q) => q.every((v) => Math.abs(v * 1e6 - Math.round(v * 1e6)) < 1e-6)), f, '6 decimals');
      check(p.areaM2 >= 3.5, f, 'area >= 4 m2 (raw ring)');
      check(Math.abs(areaM2(ring) - p.areaM2) <= Math.max(0.15, 0.002 * p.areaM2), f, 'areaM2 ' + p.areaM2 + ' vs ' + areaM2(ring));
      const c = centroidOf(ring);
      check(Math.abs(c[0] - p.centroid[0]) < 2e-6 && Math.abs(c[1] - p.centroid[1]) < 2e-6, f, 'centroid');
    }
    expect(bad).toEqual([]);
  });

  it('lies in the documented coverage (core + buildingsExtra + required-hospital halo)', () => {
    const { core, buildingsExtra } = region.regions;
    const far = features.filter((f) => {
      const [lon, lat] = f.properties.centroid;
      if (inBox(core, lon, lat) || buildingsExtra.some((b) => inBox(b, lon, lat))) return false;
      return Math.min(...hospitals.map((h) => hav(h.geometry.coordinates[0], h.geometry.coordinates[1], lon, lat))) >= 400;
    });
    expect(far.map((f) => f.id)).toEqual([]);
  });

  it('REAL vs ESTIMATED is honest against the raw OSM tags', () => {
    const rejected = new Set(index.stats.rejectedHeightTags.map((r) => r.id));
    const bad = [];
    const check = (ok, f, what) => { if (!ok && bad.length < 20) bad.push(f.id + ': ' + what); };
    for (const f of features) {
      const p = f.properties;
      const tags = raw.get(p.id);
      check(!!tags, f, 'present in raw OSM');
      if (!tags) continue;
      const lv = parseLevels(tags['building:levels']);
      const h = parseHeightM(tags.height);
      if (p.heightSource === 'osm:height') {
        check(h !== null && Math.abs(p.height - h) < 0.051, f, 'osm:height matches the tag');
      } else if (p.heightSource === 'osm:levels') {
        check(lv !== null && p.levels === lv, f, 'osm:levels matches the tag');
        check(h === null || rejected.has(p.id), f, 'height tag ignored only when rejected as implausible');
      } else {
        check(lv === null && p.levels === null, f, 'estimated only without a levels tag');
        check(h === null || rejected.has(p.id), f, 'estimated only without a (plausible) height tag');
        check(p.height >= 3 && p.height <= 45, f, 'estimated height ' + p.height + ' within [3,45]');
      }
      check(p.levels === null || p.levels === lv, f, 'levels = tag');
      if (p.typeSource === 'osm:building') check(String(tags.building).toLowerCase() !== 'yes' && p.osmBuilding === tags.building, f, 'osm:building type from a specific tag');
      check(p.name === (tags.name || tags['name:en'] || null), f, 'name = tag');
    }
    expect(bad).toEqual([]);
  });

  it('heights are visibly varied, not a constant (histogram + spread)', () => {
    const est = features.filter((f) => f.properties.heightSource === 'estimated').map((f) => f.properties.height);
    const all = features.map((f) => f.properties.height);
    const mean = all.reduce((a, b) => a + b, 0) / all.length;
    const sd = Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / all.length);
    expect(sd).toBeGreaterThan(2);
    const bins = new Map();
    for (const h of est) bins.set(Math.floor(h / 3), (bins.get(Math.floor(h / 3)) || 0) + 1);
    const bigBins = [...bins.values()].filter((n) => n > 0.01 * est.length).length;
    expect(bigBins).toBeGreaterThanOrEqual(4);
    expect(new Set(all).size).toBeGreaterThan(50);
    const realPct = (100 * features.filter((f) => f.properties.heightSource !== 'estimated').length) / features.length;
    expect(realPct).toBeGreaterThan(3);
    expect(realPct).toBeLessThan(15);
    expect(index.stats.pctRealHeight).toBeCloseTo(realPct, 1);
  });

  it('links the 7 required hospitals to nearby real footprints', () => {
    expect(hospitals).toHaveLength(7);
    for (const h of hospitals) {
      const [lon, lat] = h.geometry.coordinates;
      const near = features.filter((f) => hav(lon, lat, f.properties.centroid[0], f.properties.centroid[1]) <= 150);
      expect(near.length, h.properties.curatedKey).toBeGreaterThanOrEqual(1);
      expect(features.some((f) => f.properties.facilityId === h.id), h.properties.curatedKey).toBe(true);
    }
    const facIds = new Set();
    for (const ds of ['hospitals', 'shelters', 'facilities']) for (const f of readJson(GD, `${ds}.geojson`).features) facIds.add(f.properties.id);
    for (const f of features) if (f.properties.facilityId) expect(facIds.has(f.properties.facilityId)).toBe(true);
  });

  it('popEst sums to the configured core target and the raster matches the buildings', () => {
    const cfg = readJson(ROOT, 'public', 'simulation_config', 'population.json');
    expect(cfg.classification).toBe('ESTIMATED');
    expect(cfg.basis).toMatch(/2011/);
    expect(cfg.targetCoreTotal).toBeGreaterThan(100000);
    const core = region.regions.core;
    let coreT = 0;
    let allT = 0;
    const popByType = {};
    const bad = [];
    for (const f of features) {
      const p = f.properties;
      if (!(p.popEst >= 0) || Math.abs(p.popEst * 10 - Math.round(p.popEst * 10)) > 1e-6 || (p.type === 'utility' && p.popEst !== 0)) bad.push(p.id);
      allT += Math.round(p.popEst * 10);
      if (inBox(core, p.centroid[0], p.centroid[1])) coreT += Math.round(p.popEst * 10);
      popByType[p.type] = (popByType[p.type] || 0) + p.popEst;
    }
    expect(bad.slice(0, 20)).toEqual([]);
    expect(coreT).toBe(Math.round(cfg.targetCoreTotal * 10));
    expect(popByType.residential / (allT / 10)).toBeGreaterThan(0.6); // residential dominated
    // independent rasterisation on the dem.json grid (row 0 = north)
    const { west, north, east, south } = dem.bbox;
    const dLon = (east - west) / dem.cols;
    const dLat = (north - south) / dem.rows;
    const mine = new Float64Array(dem.cols * dem.rows);
    for (const f of features) {
      const [lon, lat] = f.properties.centroid;
      const c = Math.min(dem.cols - 1, Math.floor((lon - west) / dLon));
      const r = Math.min(dem.rows - 1, Math.floor((north - lat) / dLat));
      mine[r * dem.cols + c] += f.properties.popEst;
    }
    const buf = fs.readFileSync(path.join(GD, 'terrain', 'population_density.bin'));
    expect(buf.length).toBe(dem.cols * dem.rows * 4);
    const ras = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    let sum = 0;
    let maxDiff = 0;
    for (let i = 0; i < ras.length; i++) {
      sum += ras[i];
      maxDiff = Math.max(maxDiff, Math.abs(ras[i] - mine[i]));
    }
    expect(ras.every((v) => v >= 0)).toBe(true);
    expect(maxDiff).toBeLessThan(0.05);
    expect(Math.abs(sum - allT / 10)).toBeLessThan(1);
    expect(index.stats.population.coreTotal).toBe(cfg.targetCoreTotal);
  });

  it('writes a manifest fragment with field classifications and the population DEM block', () => {
    const part = readJson(ROOT, 'data-raw', 'parts', 'build-buildings.json');
    const ds = part.datasets.buildings;
    expect(ds.file).toBe('buildings/index.json');
    expect(ds.kind).toBe('chunked-geojson');
    expect(ds.classification).toBe('REAL');
    expect(ds.fieldClassification.geometry).toBe('REAL');
    expect(ds.fieldClassification.popEst).toBe('ESTIMATED');
    expect(ds.fieldClassification.height).toMatch(/REAL/);
    expect(ds.fieldClassification.height).toMatch(/ESTIMATED/);
    expect(ds.fieldClassification.type).toMatch(/ESTIMATED/);
    expect(ds.fieldClassificationRule.height.ESTIMATED).toEqual(['estimated']);
    expect(ds.featureCount).toBe(features.length);
    expect(ds.license).toMatch(/ODbL/);
    const pop = part.demBlocks.population;
    expect(pop.file).toBe('terrain/population_density.bin');
    expect(pop.encoding).toBe('float32-le');
    expect(pop.classification).toBe('ESTIMATED');
    expect(pop.method).toMatch(/NOT census/);
    expect(pop.total).toBeCloseTo(index.stats.population.rasterTotal, 1);
  });
});
