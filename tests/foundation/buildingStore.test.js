import { describe, it, expect } from 'vitest';
import { BuildingStore } from '../../src/data/BuildingStore.js';
import { Grid } from '../../src/geo/Grid.js';
import { createSyntheticPackage } from '../helpers/syntheticData.js';
import { polygonAreaM2, polygonCentroid, bboxOf } from '../../src/geo/geom.js';
import { mulberry32 } from '../../src/core/rng.js';
import { setLogLevel } from '../../src/core/log.js';

setLogLevel('silent');

const BASE = '/geographic_data/';
const pkg = createSyntheticPackage();
const chunkFiles = Object.keys(pkg.files).filter((k) => /c_\d+_\d+\.geojson$/.test(k)).sort();
const chunk = (i) => pkg.files[chunkFiles[i]];
const grid = Grid.fromBBox({ west: 79.6, south: 11.8, east: 79.92, north: 12.08 }, 40);

describe('BuildingStore.addChunk', () => {
  it('returns {from,to} (to exclusive) and keeps ids/indexOf consistent', () => {
    const s = new BuildingStore(grid);
    expect(s.count).toBe(0);
    const r1 = s.addChunk(chunk(0));
    expect(r1).toEqual({ from: 0, to: 20 });
    const r2 = s.addChunk(chunk(1));
    expect(r2).toEqual({ from: 20, to: 40 });
    expect(s.count).toBe(40);
    expect(s.ids).toHaveLength(40);
    for (let i = 0; i < 40; i++) expect(s.indexOf(s.ids[i])).toBe(i);
    expect(s.indexOf('nope')).toBe(-1);
    expect(s.has(s.ids[3])).toBe(true);
    expect(s.has('w0')).toBe(false);
    expect(s.indexOf(1000)).toBe(-1);
  });

  it('round-trips every property of the ARCHITECTURE 5.4 feature (getProps)', () => {
    const s = new BuildingStore(grid);
    s.addChunk(chunk(0));
    const feats = chunk(0).features;
    for (let i = 0; i < feats.length; i++) {
      const p = feats[i].properties;
      const got = s.getProps(i);
      expect(got.id).toBe(p.id);
      expect(got.type).toBe(p.type);
      expect(got.typeSource).toBe(p.typeSource);
      expect(got.osmBuilding).toBe(p.osmBuilding);
      expect(got.name).toBe(p.name);
      expect(got.levels).toBe(p.levels);
      expect(got.height).toBeCloseTo(p.height, 4);
      expect(got.heightSource).toBe(p.heightSource);
      expect(got.areaM2).toBeCloseTo(p.areaM2, 2);
      expect(got.centroid).toEqual(p.centroid);
      expect(got.orientationDeg).toBeCloseTo(p.orientationDeg, 4);
      expect(got.popEst).toBeCloseTo(p.popEst, 4);
      expect(got.facilityId).toBe(p.facilityId);
      expect(got.index).toBe(i);
    }
    expect(() => s.getProps(-1)).toThrow(RangeError);
    expect(() => s.getProps(20)).toThrow(RangeError);
  });

  it('typed columns hold the same values; levels NaN when absent; height source codes', () => {
    const s = new BuildingStore(grid);
    s.addChunk(chunk(0));
    const feats = chunk(0).features;
    for (let i = 0; i < feats.length; i++) {
      const p = feats[i].properties;
      expect(s.lon[i]).toBe(p.centroid[0]);
      expect(s.lat[i]).toBe(p.centroid[1]);
      expect(s.heightM[i]).toBeCloseTo(p.height, 4);
      expect(s.areaM2[i]).toBeCloseTo(p.areaM2, 2);
      expect(s.popEst[i]).toBeCloseTo(p.popEst, 4);
      if (p.levels === null) expect(Number.isNaN(s.levels[i])).toBe(true);
      else expect(s.levels[i]).toBe(p.levels);
      expect(s.typeName(i)).toBe(p.type);
      expect(BuildingStore.TYPES[s.typeCode[i]]).toBe(p.type);
      expect(s.heightSourceName(i)).toBe(p.heightSource);
      expect(BuildingStore.HEIGHT_SOURCES[s.heightSource[i]]).toBe(p.heightSource);
      expect(s.typeSourceName(i)).toBe(p.typeSource);
    }
    expect(s.typeCode).toBeInstanceOf(Uint8Array);
    expect(s.heightSource).toBeInstanceOf(Uint8Array);
    expect(s.cell).toBeInstanceOf(Int32Array);
    expect(s.heightM).toBeInstanceOf(Float32Array);
    expect(s.lon).toBeInstanceOf(Float64Array);
    expect(BuildingStore.TYPES).toEqual(['residential', 'commercial', 'industrial', 'public', 'institutional', 'religious', 'education', 'healthcare', 'utility', 'agricultural', 'other']);
    expect(BuildingStore.HEIGHT_SOURCES).toEqual(['osm:height', 'osm:levels', 'estimated']);
    expect(BuildingStore.typeCodeOf('healthcare')).toBe(7);
    expect(BuildingStore.typeCodeOf('spaceport')).toBe(10);
  });

  it('cell = grid cell index of the centroid (-1 outside the grid or without a grid)', () => {
    const s = new BuildingStore(grid);
    s.addChunk(chunk(0));
    for (let i = 0; i < s.count; i++) expect(s.cell[i]).toBe(grid.cellIndex(s.lon[i], s.lat[i]));
    expect(s.cell[0]).toBeGreaterThanOrEqual(0);
    const small = new BuildingStore(new Grid({ west: 0, south: 0, east: 1, north: 1, cols: 2, rows: 2 }));
    small.addChunk(chunk(0));
    expect(small.cell[0]).toBe(-1);
    const noGrid = new BuildingStore();
    noGrid.addChunk(chunk(0));
    expect(noGrid.cell[0]).toBe(-1);
    const viaOpts = new BuildingStore({ grid, capacity: 10 });
    viaOpts.addChunk(chunk(0));
    expect(viaOpts.cell[0]).toBe(grid.cellIndex(viaOpts.lon[0], viaOpts.lat[0]));
  });

  it('ring(i) rebuilds the closed footprint (micrometre precision) and bboxOf matches', () => {
    const s = new BuildingStore(grid);
    s.addChunk(chunk(2));
    const feats = chunk(2).features;
    for (let i = 0; i < feats.length; i++) {
      const orig = feats[i].geometry.coordinates[0];
      const ring = s.ring(i);
      expect(ring).toHaveLength(orig.length);
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      for (let k = 0; k < orig.length; k++) {
        expect(ring[k][0]).toBeCloseTo(orig[k][0], 9);
        expect(ring[k][1]).toBeCloseTo(orig[k][1], 9);
      }
      const bb = bboxOf(orig);
      const got = s.bboxOf(i);
      for (let k = 0; k < 4; k++) expect(got[k]).toBeCloseTo(bb[k], 9);
    }
    const f = s.toFeature(1);
    expect(f.type).toBe('Feature');
    expect(f.geometry.type).toBe('Polygon');
    expect(f.geometry.coordinates[0]).toHaveLength(5);
    expect(f.properties.id).toBe(feats[1].properties.id);
  });

  it('skips duplicate ids and non-polygon geometries (counted), handles MultiPolygon', () => {
    const s = new BuildingStore(grid);
    s.addChunk(chunk(0));
    const r = s.addChunk(chunk(0)); // same ids again
    expect(r).toEqual({ from: 20, to: 20 });
    expect(s.count).toBe(20);
    expect(s.duplicatesSkipped).toBe(20);
    const sq = [[79.8, 11.9], [79.801, 11.9], [79.801, 11.901], [79.8, 11.901], [79.8, 11.9]];
    const r2 = s.addChunk({ features: [
      { type: 'Feature', id: 'pt', properties: { id: 'pt' }, geometry: { type: 'Point', coordinates: [79.8, 11.9] } },
      { type: 'Feature', id: 'mp', properties: { id: 'mp', type: 'public' }, geometry: { type: 'MultiPolygon', coordinates: [[sq]] } },
      { type: 'Feature', id: 'tiny', properties: { id: 'tiny' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 1]]] } },
    ] });
    expect(r2).toEqual({ from: 20, to: 21 });
    expect(s.geometrySkipped).toBe(2);
    expect(s.getProps(20).type).toBe('public');
    expect(s.addChunk({ features: [] })).toEqual({ from: 21, to: 21 });
    expect(s.addChunk(null)).toEqual({ from: 21, to: 21 });
  });

  it('derives centroid and area from the ring when the properties lack them; unknown values stay unknown', () => {
    const s = new BuildingStore(grid);
    const sq = [[79.8, 11.9], [79.8004, 11.9], [79.8004, 11.9003], [79.8, 11.9003], [79.8, 11.9]];
    s.addChunk({ features: [{ type: 'Feature', id: 'wZ', properties: { id: 'wZ' }, geometry: { type: 'Polygon', coordinates: [sq] } }] });
    const p = s.getProps(0);
    const c = polygonCentroid(sq);
    expect(p.centroid[0]).toBeCloseTo(c[0], 9);
    expect(p.areaM2).toBeCloseTo(polygonAreaM2(sq), 1);
    expect(p.type).toBe('other');
    expect(p.height).toBeNull(); // never invented
    expect(p.levels).toBeNull();
    expect(p.orientationDeg).toBeNull();
    expect(p.osmBuilding).toBeNull();
    expect(p.name).toBeNull();
    expect(p.facilityId).toBeNull();
    expect(p.heightSource).toBe('estimated'); // unknown source is reported as the non-REAL class
    expect(p.popEst).toBe(0);
    // id may come from feature.id when properties.id is absent
    const s2 = new BuildingStore(grid);
    s2.addChunk({ features: [{ type: 'Feature', id: 'only-feature-id', properties: {}, geometry: { type: 'Polygon', coordinates: [sq] } }] });
    expect(s2.ids[0]).toBe('only-feature-id');
  });
});

describe('BuildingStore growth, change events, compaction', () => {
  function bigChunk(start, n, rnd) {
    const feats = [];
    for (let k = 0; k < n; k++) {
      const cx = 79.74 + rnd() * 0.13;
      const cy = 11.88 + rnd() * 0.18;
      const h = 0.00005;
      const ring = [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h], [cx - h, cy - h]];
      const id = `w${start + k}`;
      feats.push({ type: 'Feature', id, properties: { id, type: 'residential', height: 3 + (k % 10), heightSource: 'estimated', centroid: [cx, cy], popEst: 3, areaM2: 100, levels: null }, geometry: { type: 'Polygon', coordinates: [ring] } });
    }
    return { type: 'FeatureCollection', features: feats };
  }

  it('grows past its initial capacity keeping all data valid (typed arrays are re-allocated)', () => {
    const s = new BuildingStore(grid, { capacity: 8 });
    const rnd = mulberry32(5);
    const sources = [];
    for (let c = 0; c < 6; c++) {
      const fc = bigChunk(c * 2000, 2000, rnd);
      sources.push(fc);
      const r = s.addChunk(fc);
      expect(r).toEqual({ from: c * 2000, to: (c + 1) * 2000 });
    }
    expect(s.count).toBe(12000);
    expect(s.lon.length).toBeGreaterThanOrEqual(12000);
    for (const i of [0, 1999, 2000, 7777, 11999]) {
      const f = sources[Math.floor(i / 2000)].features[i % 2000];
      expect(s.ids[i]).toBe(f.properties.id);
      expect(s.lon[i]).toBe(f.properties.centroid[0]);
      expect(s.heightM[i]).toBeCloseTo(f.properties.height, 5);
      const ring = s.ring(i);
      expect(ring[2][0]).toBeCloseTo(f.geometry.coordinates[0][2][0], 9);
      expect(ring[2][1]).toBeCloseTo(f.geometry.coordinates[0][2][1], 9);
    }
    expect(s.indexOf('w7777')).toBe(7777);
  });

  it('reserve() pre-sizes and compact() trims slack without losing data', () => {
    const s = new BuildingStore(grid);
    s.reserve(5000);
    expect(s.lon.length).toBeGreaterThanOrEqual(5000);
    const rnd = mulberry32(1);
    s.addChunk(bigChunk(0, 3000, rnd));
    const before = [s.getProps(0), s.getProps(2999), s.ring(1500)];
    s.compact();
    expect(s.lon.length).toBe(3000);
    expect(s.heightM.length).toBe(3000);
    expect(s.typeCode.length).toBe(3000);
    expect(s.getProps(0)).toEqual(before[0]);
    expect(s.getProps(2999)).toEqual(before[1]);
    expect(s.ring(1500)).toEqual(before[2]);
    s.addChunk(bigChunk(3000, 10, rnd)); // still growable after compaction
    expect(s.count).toBe(3010);
    expect(s.getProps(3009).id).toBe('w3009');
  });

  it('onChange fires after each chunk that added buildings, supports unsubscribe, isolates errors', () => {
    const s = new BuildingStore(grid);
    const seen = [];
    const off = s.onChange((e) => seen.push(e));
    s.onChange(() => { throw new Error('listener bug'); });
    s.addChunk(chunk(0));
    s.addChunk(chunk(0)); // duplicates only: no notification
    s.addChunk(chunk(1));
    expect(seen).toEqual([{ from: 0, to: 20, count: 20 }, { from: 20, to: 40, count: 40 }]);
    off();
    s.addChunk(chunk(2));
    expect(seen).toHaveLength(2);
    expect(s.count).toBe(60);
  });

  it('stats() summarises types, height sources and population', () => {
    const s = new BuildingStore(grid);
    for (let i = 0; i < 4; i++) s.addChunk(chunk(i));
    const st = s.stats();
    expect(st.count).toBe(80);
    expect(Object.values(st.byType).reduce((a, b) => a + b, 0)).toBe(80);
    expect(st.byType.residential).toBe(16);
    expect(Object.values(st.heightSources).reduce((a, b) => a + b, 0)).toBe(80);
    expect(st.heightSources['osm:levels']).toBe(16);
    expect(st.totalPopEst).toBeGreaterThan(0);
  });

  it('is memory lean: well under 200 bytes per building including footprint rings', () => {
    const s = new BuildingStore(grid);
    s.reserve(10000);
    s.addChunk(bigChunk(0, 10000, mulberry32(3)));
    s.compact();
    const cols = ['lon', 'lat', 'heightM', 'areaM2', 'popEst', 'levels', 'orientationDeg', 'typeCode', 'heightSource', 'typeSource', 'osmBuilding', 'cell', 'ringStart', 'ringLen'];
    let bytes = 0;
    for (const c of cols) bytes += s[c].byteLength;
    bytes += s._ringData.byteLength;
    expect(bytes / 10000).toBeLessThan(120); // column arrays + 4-vertex rings (8 bytes/vertex)
  });
});
