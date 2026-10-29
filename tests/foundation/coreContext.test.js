import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCoreContext, DEFAULT_PARTS } from '../../src/data/createCoreContext.js';
import { createFsFetch } from '../../src/data/fsFetch.js';
import { GeoIndex, pointItemsFromFeatures, segmentsFromFeatures } from '../../src/data/GeoIndex.js';
import { DataManager } from '../../src/data/DataManager.js';
import { BuildingStore } from '../../src/data/BuildingStore.js';
import { EventBus } from '../../src/core/EventBus.js';
import { SimClock } from '../../src/core/SimClock.js';
import { Grid } from '../../src/geo/Grid.js';
import { PointIndex, SegmentIndex } from '../../src/geo/SpatialIndex.js';
import { haversine } from '../../src/geo/geom.js';
import region from '../../src/config/region.js';
import { setLogLevel, setLogConsole, getLogBuffer, clearLogBuffer, getLogLevel } from '../../src/core/log.js';
import { createMemoryFetch } from '../helpers/memoryFetch.js';
import { createSyntheticPackage } from '../helpers/syntheticData.js';

beforeAll(() => setLogLevel('silent'));

const BASE = '/geographic_data/';
const fresh = (mutate) => {
  const pkg = createSyntheticPackage();
  if (mutate) mutate(pkg.files);
  return { pkg, fetchImpl: createMemoryFetch(pkg.files) };
};

describe('createCoreContext (synthetic package, in-memory fetch)', () => {
  it('builds every headless part of ctx with the documented shape', async () => {
    const { pkg, fetchImpl } = fresh();
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE });
    expect(Object.keys(ctx).sort()).toEqual(['buildings', 'bus', 'cache', 'clock', 'config', 'data', 'elevation', 'grid', 'index', 'region', 'requestRender']);
    expect(ctx.region).toBe(region);
    expect(ctx.bus).toBeInstanceOf(EventBus);
    expect(ctx.clock).toBeInstanceOf(SimClock);
    expect(ctx.clock.bus).toBe(ctx.bus);
    expect(ctx.data).toBeInstanceOf(DataManager);
    expect(ctx.data.ready).toBe(true);
    expect(ctx.grid).toBeInstanceOf(Grid);
    expect(ctx.grid.equals(pkg.grid)).toBe(true);
    expect(ctx.elevation.grid).toBe(ctx.grid);
    expect(ctx.buildings).toBeInstanceOf(BuildingStore);
    expect(ctx.buildings.count).toBe(0); // buildings are not loaded unless requested
    expect(ctx.index).toBeInstanceOf(GeoIndex);
    expect(ctx.cache).toEqual({});
    expect(typeof ctx.requestRender).toBe('function');
    expect(() => ctx.requestRender()).not.toThrow();
    expect(ctx.config.quality).toBe('medium');
    expect(DEFAULT_PARTS).toEqual(['elevation', 'hospitals', 'shelters', 'facilities', 'landmarks', 'roads']);
  });

  it('indexes are ready: PointIndex for facilities, SegmentIndex for roads, exact distances', async () => {
    const { pkg, fetchImpl } = fresh();
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE });
    const { index } = ctx;
    expect(index.hospitals).toBeInstanceOf(PointIndex);
    expect(index.shelters).toBeInstanceOf(PointIndex);
    expect(index.facilities).toBeInstanceOf(PointIndex);
    expect(index.landmarks).toBeInstanceOf(PointIndex);
    expect(index.roads).toBeInstanceOf(SegmentIndex);
    expect(index.hospitals.size).toBe(3);
    expect(index.shelters.size).toBe(4);
    expect(index.facilities.size).toBe(2);
    expect(index.landmarks.size).toBe(2);
    expect(index.roads.size).toBe(pkg.counts.roads);
    const h = pkg.hospitalsAt[1];
    const near = index.hospitals.nearest(h.lon + 0.0001, h.lat, { k: 2 });
    expect(near[0].item.name).toBe('Test Hospital Centre');
    expect(near[0].item.id).toBe('n2');
    expect(near[0].item.kind).toBe('secondary');
    expect(near[0].item.props.tier).toBe('secondary');
    expect(near[0].distM).toBeCloseTo(haversine(h.lon + 0.0001, h.lat, h.lon, h.lat), 6);
    expect(near[1].distM).toBeGreaterThan(near[0].distM);
    // roads: segIndex == feature order, roadFeature returns the feature
    const roads = (await ctx.data.getJSON('roads')).features;
    const hit = index.roads.nearest(79.80, 11.945);
    expect(index.roadFeature(hit.segIndex)).toBe(roads[hit.segIndex]);
    expect(roads[hit.segIndex].properties.id).toBe(index.roads.segments[hit.segIndex].id);
    expect(index.roadFeature(9999)).toBeNull();
    expect(index.has('roads')).toBe(true);
    expect(index.has('buildings')).toBe(true);
  });

  it('loadAllBuildings:true loads every chunk (nearest first, deterministic) and compacts', async () => {
    const { pkg, fetchImpl } = fresh();
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE, loadAllBuildings: { centre: [79.8149, 11.9549] } });
    expect(ctx.buildings.count).toBe(pkg.counts.buildings);
    expect(ctx.buildings.lon.length).toBe(ctx.buildings.count); // compact()
    // nearest chunk (81_95) first
    const firstChunkIds = pkg.files[`${BASE}buildings/c_81_95.geojson`].features.map((f) => f.properties.id);
    expect(ctx.buildings.ids.slice(0, 20)).toEqual(firstChunkIds);
    const ctx2 = await createCoreContext({ fetchImpl: fresh().fetchImpl, baseUrl: BASE, loadAllBuildings: { centre: [79.8149, 11.9549], concurrency: 1 } });
    expect(ctx2.buildings.ids).toEqual(ctx.buildings.ids); // deterministic across concurrency
    // buildings index is lazy and sees all of them
    const bi = ctx.index.buildings;
    expect(bi.size).toBe(80);
    const b0 = ctx.buildings.getProps(5);
    expect(bi.nearestOne(b0.centroid[0], b0.centroid[1]).item.id).toBe(b0.id);
    expect(bi.nearestOne(b0.centroid[0], b0.centroid[1]).item.index).toBe(5);
    // 'buildings' in parts means the same thing
    const ctx3 = await createCoreContext({ fetchImpl: fresh().fetchImpl, baseUrl: BASE, parts: ['buildings'] });
    expect(ctx3.buildings.count).toBe(80);
    expect(ctx3.elevation).toBeNull(); // not requested
    expect(ctx3.grid.equals(pkg.grid)).toBe(true); // grid is always built from dem.json
    const ctx4 = await createCoreContext({ fetchImpl: fresh().fetchImpl, baseUrl: BASE, options: { loadAllBuildings: true }, parts: [] });
    expect(ctx4.buildings.count).toBe(80);
  });

  it('index.buildings rebuilds itself when more buildings arrive', async () => {
    const { pkg, fetchImpl } = fresh();
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE });
    expect(ctx.index.buildings.size).toBe(0);
    const first = ctx.index.buildings;
    expect(ctx.index.buildings).toBe(first); // cached while unchanged
    ctx.buildings.addChunk(pkg.files[`${BASE}buildings/c_80_94.geojson`]);
    const second = ctx.index.buildings;
    expect(second).not.toBe(first);
    expect(second.size).toBe(20);
    ctx.buildings.addChunk(pkg.files[`${BASE}buildings/c_81_94.geojson`]);
    expect(ctx.index.buildings.size).toBe(40);
  });

  it('parts restricts what is prepared; un-ensured indexes return null with one warning, never throw', async () => {
    const { fetchImpl } = fresh();
    setLogConsole(false);
    setLogLevel('warn');
    clearLogBuffer();
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE, parts: ['roads'] });
    expect(ctx.elevation).toBeNull();
    expect(ctx.index.roads).toBeInstanceOf(SegmentIndex);
    expect(ctx.index.hospitals).toBeNull();
    expect(ctx.index.hospitals).toBeNull();
    expect(ctx.index.shelters).toBeNull();
    const warnings = getLogBuffer().filter((e) => /index\.hospitals was not built/.test(e.message));
    expect(warnings).toHaveLength(1);
    setLogLevel('silent');
    setLogConsole(true);
    await ctx.index.ensure(['hospitals']);
    expect(ctx.index.hospitals.size).toBe(3);
    ctx.index.invalidate('hospitals');
    expect(ctx.index.has('hospitals')).toBe(false);
    await ctx.index.ensure(['hospitals', 'roads']);
    expect(ctx.index.has('hospitals')).toBe(true);
  });

  it('preloads other dataset ids named in parts and tolerates unavailable ones', async () => {
    const { fetchImpl } = fresh((files) => {
      files[`${BASE}manifest.json`].datasets.roadgraph = { file: 'roadgraph.json', kind: 'json', classification: 'REAL', featureCount: 0 };
      files[`${BASE}roadgraph.json`] = { nodeCount: 0, edgeCount: 0 };
    });
    setLogLevel('silent');
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE, parts: ['roadgraph', 'coastline'] });
    expect(ctx.data.peek('roadgraph')).toEqual({ nodeCount: 0, edgeCount: 0 });
    expect(fetchImpl.calls).not.toContain(`${BASE}coastline.geojson`);
  });

  it('a dataset missing from the manifest degrades to an empty index with a recorded warning', async () => {
    const { fetchImpl } = fresh((files) => {
      delete files[`${BASE}manifest.json`].datasets.facilities;
      delete files[`${BASE}manifest.json`].datasets.roads;
    });
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE });
    expect(ctx.index.facilities.size).toBe(0);
    expect(ctx.index.facilities.nearest(79.8, 11.9)).toEqual([]);
    expect(ctx.index.roads.size).toBe(0);
    expect(ctx.index.roads.nearest(79.8, 11.9)).toBeNull();
    expect(ctx.index.missing.sort()).toEqual(['facilities', 'roads']);
    expect(ctx.index.hospitals.size).toBe(3);
  });

  it('degrades to a fallback grid when dem.json is missing, and fails clearly without a manifest', async () => {
    const { fetchImpl } = fresh((files) => {
      delete files[`${BASE}terrain/dem.json`];
    });
    const ctx = await createCoreContext({ fetchImpl, baseUrl: BASE });
    expect(ctx.elevation).toBeNull();
    expect(ctx.grid.equals(Grid.fromBBox(region.regions.sim, 40))).toBe(true);
    await expect(createCoreContext({ fetchImpl: createMemoryFetch({}), baseUrl: BASE })).rejects.toThrow(/manifest/);
  });

  it('emits monotonic boot:progress (stage "core", 0..100), calls onProgress, honours options', async () => {
    const { fetchImpl } = fresh();
    const bus = new EventBus();
    const events = [];
    bus.on('boot:progress', (e) => events.push(e));
    const calls = [];
    const ctx = await createCoreContext({
      fetchImpl, baseUrl: BASE, bus, options: '?quality=low&exag=3.5', loadAllBuildings: true, onProgress: (p, l) => calls.push([p, l]),
    });
    expect(ctx.bus).toBe(bus);
    expect(events.length).toBeGreaterThan(3);
    expect(events.every((e) => e.stage === 'core')).toBe(true);
    for (let i = 1; i < events.length; i++) expect(events[i].pct).toBeGreaterThanOrEqual(events[i - 1].pct);
    expect(events.at(-1).pct).toBe(100);
    expect(calls.at(-1)[0]).toBe(100);
    expect(ctx.config.quality).toBe('low');
    expect(ctx.config.exaggeration).toBe(3.5);
    expect(ctx.elevation.exaggeration).toBe(3.5);
  });

  it('?debug turns on debug logging (restored afterwards by the test)', async () => {
    const { fetchImpl } = fresh();
    const before = getLogLevel();
    setLogConsole(false);
    await createCoreContext({ fetchImpl, baseUrl: BASE, options: '?debug', parts: [] });
    expect(getLogLevel()).toBe('debug');
    setLogLevel(before);
    setLogConsole(true);
  });

  it('GeoIndex converters skip non-point / non-line geometry', () => {
    const items = pointItemsFromFeatures({ features: [
      { type: 'Feature', id: 'a', properties: { name: 'A', kind: 'x' }, geometry: { type: 'Point', coordinates: [1, 2] } },
      { type: 'Feature', id: 'b', properties: {}, geometry: { type: 'Polygon', coordinates: [] } },
      { type: 'Feature', id: 'c', properties: { id: 'cc', tier: 'major' }, geometry: { type: 'Point', coordinates: [3, 4] } },
    ] });
    expect(items.map((i) => [i.id, i.lon, i.lat, i.kind, i.index])).toEqual([['a', 1, 2, 'x', 0], ['cc', 3, 4, 'major', 2]]);
    const segs = segmentsFromFeatures({ features: [
      { type: 'Feature', id: 'r1', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
      { type: 'Feature', id: 'r2', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } },
    ] });
    expect(segs).toHaveLength(2); // positions preserved (segIndex == feature order)
    expect(segs[1].coords).toEqual([]);
  });
});

describe('createFsFetch + the same context built from files on disk', () => {
  let dir;
  const pkg = createSyntheticPackage();
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdt-fsfetch-'));
    for (const [p, v] of Object.entries(pkg.files)) {
      const file = path.join(dir, p);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, v instanceof Uint8Array ? v : JSON.stringify(v));
    }
    await fs.writeFile(path.join(dir, 'secret.txt'), 'top secret');
  });
  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('serves files with content-type/length, ignores origin and query, 404s, refuses traversal', async () => {
    const f = createFsFetch(path.join(dir, 'geographic_data'));
    const r = await f('/manifest.json?v=3');
    expect(r.ok).toBe(true);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/json');
    const json = await r.json();
    expect(json.datasets.roads.file).toBe('roads.geojson');
    expect(Number(r.headers.get('content-length'))).toBeGreaterThan(100);
    const abs = await f('http://localhost:5173/geographic_data_x/manifest.json');
    expect(abs.status).toBe(404);
    const rootFetch = createFsFetch(dir);
    expect((await rootFetch('http://localhost:5173/geographic_data/manifest.json')).status).toBe(200);
    const bin = await rootFetch('/geographic_data/terrain/dem.bin');
    expect(bin.headers.get('content-type')).toBe('application/octet-stream');
    expect(new Uint8Array(await bin.arrayBuffer())).toEqual(pkg.files[`${BASE}terrain/dem.bin`]);
    expect((await rootFetch('/geographic_data/nope.json')).status).toBe(404);
    expect((await rootFetch('/geographic_data')).status).toBe(404); // a directory
    // URL parsing normalises plain dot segments away (stays inside the root -> simply not found) ...
    expect((await f('/../secret.txt')).status).toBe(404);
    // ... and an encoded-slash traversal that survives URL parsing is refused by the root guard
    expect((await f('/a/%2e%2e%2f%2e%2e%2fsecret.txt')).status).toBe(403);
    expect((await f('/%zz')).status).toBe(400);
  });

  it('createCoreContext reads the on-disk package identically to the in-memory one', async () => {
    const ctxDisk = await createCoreContext({ fetchImpl: createFsFetch(dir), baseUrl: BASE, loadAllBuildings: true });
    const ctxMem = await createCoreContext({ fetchImpl: createMemoryFetch(pkg.files), baseUrl: BASE, loadAllBuildings: true });
    expect(ctxDisk.grid.equals(ctxMem.grid)).toBe(true);
    expect(Array.from(ctxDisk.elevation.elev)).toEqual(Array.from(ctxMem.elevation.elev));
    expect(Array.from(ctxDisk.elevation.surface)).toEqual(Array.from(ctxMem.elevation.surface));
    expect(ctxDisk.buildings.ids).toEqual(ctxMem.buildings.ids);
    expect(ctxDisk.index.roads.size).toBe(ctxMem.index.roads.size);
    expect(ctxDisk.data.provenance().map((p) => p.id)).toEqual(ctxMem.data.provenance().map((p) => p.id));
  });
});
