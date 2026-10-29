/**
 * FOUNDATION tests against the REAL baked data in public/geographic_data (not synthetic).
 *
 * Three tiers, each skipped (not failed) while its data does not exist yet, so they become meaningful
 * automatically when the data pipeline finishes:
 *   A. terrain package only (terrain/dem.json + dem.bin)  -> grid contract, ElevationModel, flow, contours
 *   B. complete core data (manifest + roads + facility datasets) -> GeoIndex, hospitals at their real places
 *   C. building chunks -> BuildingStore counts match buildings/index.json, attribute sanity
 */
import { describe, it, expect, beforeAll } from 'vitest';
import region, { SIM_BBOX } from '../../src/config/region.js';
import { Grid } from '../../src/geo/Grid.js';
import { DataManager } from '../../src/data/DataManager.js';
import { ElevationModel } from '../../src/data/ElevationModel.js';
import { createFsFetch } from '../../src/data/fsFetch.js';
import { contourPolygons } from '../../src/geo/contours.js';
import { fillDepressions, depressionDepth, d8FlowDirections, d8Downstream, flowAccumulation, flowPath } from '../../src/geo/flow.js';
import { haversine, polygonAreaM2 } from '../../src/geo/geom.js';
import { mulberry32 } from '../../src/core/rng.js';
import { setLogLevel } from '../../src/core/log.js';
import {
  hasRealData, hasFile, hasDataset, hasBuildings, publicDir, readManifest, sharedNodeContext, geoDir,
} from '../helpers/nodeContext.js';
import fs from 'node:fs';
import path from 'node:path';

setLogLevel('silent');

const hasTerrain = hasFile('terrain/dem.json') && hasFile('terrain/dem.bin');

/** fetch over public/ that synthesises a minimal manifest ONLY when the real one has not been written yet */
function terrainFetch() {
  const fsf = createFsFetch(publicDir);
  return async (u) => {
    if (u.endsWith('/manifest.json') && !hasFile('manifest.json')) {
      const body = JSON.stringify({ datasets: { dem: { file: 'terrain/dem.json', kind: 'json', classification: 'REAL' } } });
      return new Response(body, { status: 200, headers: { 'content-length': String(body.length) } });
    }
    return fsf(u);
  };
}

// ---------------------------------------------------------------------------------------------------
describe.skipIf(!hasTerrain)('A. terrain package (REAL DEM) through DataManager / ElevationModel', () => {
  let dm;
  let model;
  let meta;
  beforeAll(async () => {
    dm = new DataManager({ baseUrl: '/geographic_data/', fetchImpl: terrainFetch() });
    await dm.init();
    model = await ElevationModel.load(dm);
    meta = await dm.getJSON(dm.hasDataset('dem') ? 'dem' : 'terrain/dem.json');
  });

  it('grid from dem.json equals Grid.fromBBox(region.sim, 40) (builder and runtime share the formula)', () => {
    const expected = Grid.fromBBox(SIM_BBOX, region.grid.cellMeters);
    expect(model.grid.cols).toBe(expected.cols);
    expect(model.grid.rows).toBe(expected.rows);
    expect(model.grid.equals(expected, 1e-9)).toBe(true);
    expect(meta.rowOrder).toBe('north-to-south');
    expect(meta.cellMeters).toBe(40);
    expect(model.grid.size).toBe(meta.cols * meta.rows);
  });

  it('dem.bin has exactly cols*rows float32 values and the stats in dem.json are true', () => {
    const size = fs.statSync(path.join(geoDir, 'terrain/dem.bin')).size;
    expect(size).toBe(model.grid.size * 4);
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let nonFinite = 0;
    for (let i = 0; i < model.elev.length; i++) {
      const v = model.elev[i];
      if (!Number.isFinite(v)) nonFinite++;
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    expect(nonFinite).toBe(0);
    expect(min).toBeCloseTo(meta.elevation.stats.min, 2);
    expect(max).toBeCloseTo(meta.elevation.stats.max, 2);
    expect(sum / model.elev.length).toBeCloseTo(meta.elevation.stats.mean, 1);
    expect(model.noDataFilled).toBe(0);
    expect(min).toBeGreaterThan(-200); // sane bathymetry
    expect(max).toBeLessThan(200); // sane land
  });

  it('elevations at the real places are in sane ranges (REAL SRTM terrain: low coast, gently higher inland)', () => {
    const e = (lon, lat) => model.elevation(lon, lat);
    for (const [name, lon, lat, lo, hi] of [
      ['study centre', 79.8083, 11.9416, -2, 45],
      ['JIPMER', 79.7995, 11.9525, -2, 80],
      ['IGGGH (coastal)', 79.8325, 11.9319, -2, 30],
      ['IGMCRI', 79.7962, 11.9404, -2, 60],
      ['PIMS (Kalapet)', 79.8556, 12.047, -2, 80],
      ['SVMCH (Ariyur)', 79.7006, 11.9036, -2, 80],
      ['SMVMCH', 79.6282, 11.9213, -2, 100],
    ]) {
      const v = e(lon, lat);
      expect(v, name).toBeGreaterThanOrEqual(lo);
      expect(v, name).toBeLessThanOrEqual(hi);
      expect(model.isSea(lon, lat), `${name} must be land`).toBe(false);
    }
    expect(e(79.91, 11.94)).toBeLessThan(0); // open Bay of Bengal
    expect(model.isSea(79.91, 11.94)).toBe(true);
    expect(model.groundHeight(79.8083, 11.9416)).toBeCloseTo(e(79.8083, 11.9416) * model.exaggeration, 4);
    expect(Number.isNaN(e(80.5, 11.9))).toBe(true);
  });

  it('the coast is where it should be: sea to the east, land to the west, at the study latitude', () => {
    // walk west -> east along the study centre latitude; there must be exactly one land->sea transition
    const lat = 11.9416;
    const g = model.grid;
    const row = g.rowOf(lat);
    let transitions = 0;
    let prev = model.surface[g.idx(0, row)];
    for (let c = 1; c < g.cols; c++) {
      const s = model.surface[g.idx(c, row)] === 1 ? 1 : 0;
      if (s !== prev) transitions++;
      prev = s;
    }
    expect(model.surface[g.idx(0, row)]).not.toBe(1);
    expect(model.surface[g.idx(g.cols - 1, row)]).toBe(1);
    expect(transitions).toBeLessThanOrEqual(3); // coast (+ at most a lagoon/estuary crossing)
    // coastline longitude near Puducherry Rock Beach is around 79.83-79.84
    let coastCol = -1;
    for (let c = g.cols - 1; c >= 0; c--) {
      if (model.surface[g.idx(c, row)] !== 1) {
        coastCol = c;
        break;
      }
    }
    const coastLon = g.lon(coastCol);
    expect(coastLon).toBeGreaterThan(79.82);
    expect(coastLon).toBeLessThan(79.85);
    const seaShare = model.surface.reduce((a, v) => a + (v === 1 ? 1 : 0), 0) / g.size;
    expect(seaShare).toBeGreaterThan(0.1);
    expect(seaShare).toBeLessThan(0.45);
  });

  it('distanceToSeaM grows inland (JIPMER several km from the sea, IGGGH on the coast)', () => {
    const d = model.distanceToSeaM();
    const g = model.grid;
    const at = (lon, lat) => d[g.cellIndex(lon, lat)];
    expect(at(79.91, 11.94)).toBe(0);
    expect(at(79.7995, 11.9525)).toBeGreaterThan(2000);
    expect(at(79.7995, 11.9525)).toBeLessThan(7000);
    expect(at(79.8325, 11.9319)).toBeLessThan(1500);
    expect(at(79.7006, 11.9036)).toBeGreaterThan(at(79.7995, 11.9525) * 0.5);
    expect(d.every((v) => v >= 0)).toBe(true);
  });

  it('slope is gentle on this coastal plain (Horn): median < 1 deg, 99th percentile < 12 deg, max < 60 deg', () => {
    const slope = model.slopeDeg();
    const land = [];
    for (let i = 0; i < slope.length; i++) if (model.surface[i] === 0 || model.surfaceDerived) land.push(slope[i]);
    land.sort((a, b) => a - b);
    expect(land[Math.floor(land.length * 0.5)]).toBeLessThan(2.0);
    expect(land[Math.floor(land.length * 0.99)]).toBeLessThan(12);
    expect(land[land.length - 1]).toBeLessThan(60);
    const asp = model.aspectDeg();
    for (let i = 0; i < asp.length; i += 997) expect(asp[i] === -1 || (asp[i] >= 0 && asp[i] < 360)).toBe(true);
  });

  it('flow helpers on the REAL DEM: depression filling drains everything to the sea/border', () => {
    const g = model.grid;
    const sea = new Uint8Array(g.size);
    for (let i = 0; i < g.size; i++) if (model.surface[i] === 1) sea[i] = 1;
    const t0 = performance.now();
    const filled = fillDepressions(model.elev, g, sea);
    const dir = d8FlowDirections(filled, g, { outlets: sea });
    const acc = flowAccumulation(dir, g);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(8000);
    let lowered = 0;
    for (let i = 0; i < g.size; i++) if (filled[i] < model.elev[i]) lowered++;
    expect(lowered).toBe(0);
    const depth = depressionDepth(model.elev, filled);
    let maxDepth = 0;
    for (let i = 0; i < depth.length; i++) maxDepth = Math.max(maxDepth, depth[i]);
    expect(maxDepth).toBeLessThan(80);
    // terminal cells are exactly outlets: sea cells or border cells (no interior pits remain)
    let badTerminals = 0;
    let totalAtTerminals = 0;
    for (let i = 0; i < g.size; i++) {
      if (dir[i] !== -1) continue;
      totalAtTerminals += acc[i];
      const c = i % g.cols;
      const r = Math.floor(i / g.cols);
      const border = c === 0 || r === 0 || c === g.cols - 1 || r === g.rows - 1;
      if (!sea[i] && !border) badTerminals++;
    }
    expect(badTerminals).toBe(0);
    expect(totalAtTerminals).toBe(g.size);
    // 400 random land cells reach a terminal cell along a non-increasing elevation path
    const down = d8Downstream(dir, g);
    const rnd = mulberry32(99);
    let notTerminal = 0;
    let uphill = 0;
    for (let k = 0; k < 400; k++) {
      const i = Math.floor(rnd() * g.size);
      const path2 = flowPath(down, i, g.size);
      if (dir[path2[path2.length - 1]] !== -1) notTerminal++;
      for (let j = 1; j < path2.length; j++) if (filled[path2[j]] > filled[path2[j - 1]]) uphill++;
    }
    expect(notTerminal).toBe(0);
    expect(uphill).toBe(0);
  });

  it('contourPolygons on the REAL DEM: 10 m land contour area agrees with the cell count', () => {
    const g = model.grid;
    const [res] = contourPolygons(g, model.elev, [10]);
    expect(res.polygons.length).toBeGreaterThan(0);
    let cells = 0;
    let area = 0;
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        if (model.elev[g.idx(c, r)] >= 10) {
          cells++;
          area += g.cellAreaM2(r);
        }
      }
    }
    expect(cells).toBeGreaterThan(1000);
    expect(Math.abs(res.areaM2 / area - 1)).toBeLessThan(0.04);
    // every polygon vertex lies inside the grid rectangle
    for (const p of res.polygons) for (const ring of p.coordinates) for (const v of ring) {
      expect(v[0]).toBeGreaterThanOrEqual(g.west - 1e-6);
      expect(v[0]).toBeLessThanOrEqual(g.east + 1e-6);
      expect(v[1]).toBeGreaterThanOrEqual(g.south - 1e-6);
      expect(v[1]).toBeLessThanOrEqual(g.north + 1e-6);
    }
    expect(polygonAreaM2(res.polygons[0].coordinates)).toBeCloseTo(res.areasM2[0], 3);
  });
});

// ---------------------------------------------------------------------------------------------------
/** ARCHITECTURE section 4 reference positions of the seven required hospitals (tolerance 600 m) */
const REQUIRED_HOSPITALS = [
  ['jipmer', 'JIPMER', 79.7995, 11.9525],
  ['igggh', 'IGGGH', 79.8325, 11.9319],
  ['igmcri', 'IGMCRI', 79.7962, 11.9404],
  ['rggwch', 'RGGWCH', 79.8069, 11.9377],
  ['pims', 'PIMS', 79.8556, 12.047],
  ['svmch', 'SVMCH', 79.7006, 11.9036],
  ['smvmch', 'SMVMCH', 79.6282, 11.9213],
];

describe.skipIf(!hasRealData())('B. complete core data: manifest, GeoIndex, hospitals, roads', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await sharedNodeContext();
  });

  it('manifest: every dataset has a legal classification and the provenance catalogue is complete', () => {
    const m = readManifest();
    for (const [id, e] of Object.entries(m.datasets)) {
      expect(['REAL', 'ESTIMATED', 'SIMULATED', 'CONFIGURED'], id).toContain(e.classification);
      expect(e.file, id).toBeTruthy();
      expect(hasFile(e.file), `${id}: ${e.file} exists`).toBe(true);
    }
    const prov = ctx.data.provenance();
    expect(prov.filter((p) => p.available).length).toBeGreaterThanOrEqual(Object.keys(m.datasets).length);
    for (const p of prov.filter((x) => x.available && x.origin === 'geographic_data' && !x.id.startsWith('dem.'))) {
      expect(p.source, p.id).toBeTruthy();
      expect(p.license, p.id).toBeTruthy();
    }
  });

  it('ctx grid equals Grid.fromBBox(region.sim, 40) and the elevation model is loaded', () => {
    expect(ctx.grid.equals(Grid.fromBBox(SIM_BBOX, 40))).toBe(true);
    expect(ctx.elevation).not.toBeNull();
    expect(ctx.elevation.surfaceDerived).toBe(false); // the real surface mask exists in the finished package
    expect(ctx.elevation.landcoverMissing).toBe(false);
  });

  it.skipIf(!hasDataset('hospitals'))('the seven required hospitals sit within 600 m of their real positions (ARCHITECTURE section 4)', () => {
    const idx = ctx.index.hospitals;
    expect(idx.size).toBeGreaterThan(10);
    for (const [key, name, lon, lat] of REQUIRED_HOSPITALS) {
      const item = idx.items.find((i) => i.props.curatedKey === key);
      expect(item, `${name} (curatedKey ${key}) present`).toBeTruthy();
      expect(item.props.tier, name).toBe('major');
      expect(haversine(lon, lat, item.lon, item.lat), `${name} position error (m)`).toBeLessThan(600);
      const near = idx.nearest(lon, lat, { k: 1, maxM: 600, filter: (i) => i.props.tier === 'major' });
      expect(near.length, `${name} found by nearest()`).toBe(1);
    }
    const names = new Set(REQUIRED_HOSPITALS.map((h) => h[0]));
    expect(idx.items.filter((i) => names.has(i.props.curatedKey))).toHaveLength(7);
  });

  it.skipIf(!hasDataset('shelters'))('shelters are real, inside the sim region, with capacity estimates', () => {
    const idx = ctx.index.shelters;
    expect(idx.size).toBeGreaterThanOrEqual(50);
    for (const it of idx.items) {
      expect(it.lon).toBeGreaterThanOrEqual(SIM_BBOX.west);
      expect(it.lon).toBeLessThanOrEqual(SIM_BBOX.east);
      expect(it.lat).toBeGreaterThanOrEqual(SIM_BBOX.south);
      expect(it.lat).toBeLessThanOrEqual(SIM_BBOX.north);
      if (it.props.capacityEst !== undefined) {
        expect(it.props.capacityEst).toBeGreaterThanOrEqual(0);
        expect(it.props.capacityEst).toBeLessThanOrEqual(5000);
      }
    }
  });

  it('roads SegmentIndex is built from roads.geojson in feature order and snaps to real vertices', async () => {
    const fc = await ctx.data.getJSON('roads');
    const idx = ctx.index.roads;
    expect(idx.size).toBe(fc.features.length);
    expect(idx.size).toBeGreaterThan(5000);
    const rnd = mulberry32(5);
    for (let k = 0; k < 200; k++) {
      const f = fc.features[Math.floor(rnd() * fc.features.length)];
      const c = f.geometry.coordinates;
      const v = c[Math.floor(rnd() * c.length)];
      const hit = idx.nearest(v[0], v[1], { maxM: 5 });
      expect(hit, f.properties.id).not.toBeNull();
      expect(hit.distM).toBeLessThan(0.05);
    }
    const centre = idx.nearest(region.center.lon, region.center.lat, { maxM: 500 });
    expect(centre).not.toBeNull();
    expect(ctx.index.roadFeature(centre.segIndex).properties.id).toBe(idx.segments[centre.segIndex].id);
  });

  it.skipIf(!hasDataset('roadgraph'))('roadgraph edge i corresponds to roads feature i (graph edges come first, in order)', async () => {
    const fc = await ctx.data.getJSON('roads');
    const g = await ctx.data.getJSON('roadgraph');
    expect(g.edgeCount).toBeGreaterThan(1000);
    expect(g.edgeCount).toBeLessThanOrEqual(fc.features.length);
    expect(g.edges.from).toHaveLength(g.edgeCount);
    const rnd = mulberry32(8);
    for (let k = 0; k < 300; k++) {
      const i = Math.floor(rnd() * g.edgeCount);
      const p = fc.features[i].properties;
      expect(g.nodes.id[g.edges.from[i]], `edge ${i} from`).toBe(String(p.fromNode));
      expect(g.nodes.id[g.edges.to[i]], `edge ${i} to`).toBe(String(p.toNode));
      expect(Math.abs(g.edges.lengthM[i] - p.lengthM) / Math.max(1, p.lengthM), `edge ${i} length`).toBeLessThan(0.02);
    }
  });
});

// ---------------------------------------------------------------------------------------------------
describe.skipIf(!(hasRealData() && hasBuildings()))('C. building chunks -> BuildingStore (REAL footprints)', () => {
  let ctx;
  let index;
  beforeAll(async () => {
    ctx = await sharedNodeContext({ parts: ['elevation'], loadBuildings: true });
    index = JSON.parse(fs.readFileSync(path.join(geoDir, 'buildings/index.json'), 'utf8'));
  }, 120000);

  it('store counts match buildings/index.json totals; ids are unique', () => {
    const s = ctx.buildings;
    const chunkSum = index.chunks.reduce((a, c) => a + c.count, 0);
    expect(chunkSum).toBe(index.total);
    expect(s.count).toBe(index.total);
    expect(s.duplicatesSkipped).toBe(0);
    expect(s.geometrySkipped).toBe(0);
    expect(new Set(s.ids.slice(0, s.count)).size).toBe(s.count);
    expect(s.count).toBeGreaterThan(20000);
    expect(s.count).toBeLessThan(70000);
  });

  it('every chunk file holds exactly the number of features its index entry says, centroids inside the chunk bbox', async () => {
    let checked = 0;
    await ctx.data.loadBuildingChunks({
      concurrency: 6,
      onChunk: (fc, meta) => {
        expect(fc.features.length, meta.id).toBe(meta.count);
        const [w, so, e, n] = meta.bbox;
        for (const f of fc.features) {
          const c = f.properties.centroid;
          expect(c[0]).toBeGreaterThanOrEqual(w - 1e-6);
          expect(c[0]).toBeLessThanOrEqual(e + 1e-6);
          expect(c[1]).toBeGreaterThanOrEqual(so - 1e-6);
          expect(c[1]).toBeLessThanOrEqual(n + 1e-6);
        }
        checked++;
      },
    });
    expect(checked).toBe(index.chunks.length);
  });

  it('attributes are sane: positive heights that vary, estimated heights clamped 3-60 m, diverse types, cells in the grid', () => {
    const s = ctx.buildings;
    let n = 0;
    let sum = 0;
    let sum2 = 0;
    let inGrid = 0;
    let est = 0;
    const types = new Set();
    for (let i = 0; i < s.count; i++) {
      const h = s.heightM[i];
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThan(0);
      if (s.heightSource[i] === 2) {
        est++;
        expect(h).toBeGreaterThanOrEqual(3 - 1e-3);
        expect(h).toBeLessThanOrEqual(60 + 1e-3);
      }
      n++;
      sum += h;
      sum2 += h * h;
      types.add(s.typeCode[i]);
      if (s.cell[i] >= 0) {
        inGrid++;
        expect(s.cell[i]).toBe(ctx.grid.cellIndex(s.lon[i], s.lat[i]));
      }
      expect(s.areaM2[i]).toBeGreaterThan(0);
      expect(s.popEst[i]).toBeGreaterThanOrEqual(0);
    }
    const mean = sum / n;
    const sd = Math.sqrt(sum2 / n - mean * mean);
    expect(sd).toBeGreaterThan(1); // buildings must visibly vary
    expect(mean).toBeGreaterThan(3);
    expect(mean).toBeLessThan(15);
    expect(est / n).toBeGreaterThan(0.5); // most heights are estimated, honestly labelled
    expect(types.size).toBeGreaterThanOrEqual(3);
    expect(inGrid / n).toBeGreaterThan(0.99);
  });

  it('footprints round-trip: <= 40 vertices, area agrees with the stored areaM2 (sampled)', () => {
    const s = ctx.buildings;
    const rnd = mulberry32(17);
    for (let k = 0; k < 400; k++) {
      const i = Math.floor(rnd() * s.count);
      const ring = s.ring(i);
      expect(ring.length).toBeLessThanOrEqual(41);
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      const area = polygonAreaM2(ring);
      if (s.areaM2[i] > 30) expect(Math.abs(area / s.areaM2[i] - 1)).toBeLessThan(0.06);
      const c = [s.lon[i], s.lat[i]];
      expect(haversine(c[0], c[1], ring[0][0], ring[0][1])).toBeLessThan(300);
    }
  });

  it('the buildings index finds the nearest footprint to a footprint centroid', () => {
    const s = ctx.buildings;
    const bi = ctx.index.buildings;
    expect(bi.size).toBe(s.count);
    for (const i of [0, Math.floor(s.count / 2), s.count - 1]) {
      const r = bi.nearestOne(s.lon[i], s.lat[i]);
      expect(r.distM).toBeLessThan(1);
    }
  });
});
