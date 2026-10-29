import { describe, it, expect, beforeAll } from 'vitest';
import { DataManager } from '../../src/data/DataManager.js';
import { GeoDataProvider } from '../../src/data/GeoDataProvider.js';
import { OsmStaticProvider } from '../../src/data/OsmStaticProvider.js';
import { DATASET_IDS, DATASET_CATALOG, datasetLabel, SIMULATION_CONFIG_CATALOG } from '../../src/data/catalog.js';
import { EventBus } from '../../src/core/EventBus.js';
import { sleep } from '../../src/core/async.js';
import { setLogLevel } from '../../src/core/log.js';
import { createMemoryFetch } from '../helpers/memoryFetch.js';
import { createSyntheticPackage } from '../helpers/syntheticData.js';

beforeAll(() => setLogLevel('silent'));

const BASE = '/geographic_data/';

function setup(opts = {}) {
  const pkg = createSyntheticPackage();
  const fetchImpl = createMemoryFetch({ ...pkg.files }, opts.fetch || {});
  const bus = new EventBus();
  const events = [];
  bus.onAny((p, e) => events.push([e, p]));
  const dm = new DataManager({ baseUrl: BASE, fetchImpl, bus });
  return { pkg, fetchImpl, bus, events, dm };
}

describe('DataManager.init / manifest / classification', () => {
  it('loads the manifest and exposes dataset info with provider and classification', async () => {
    const { dm, pkg, events } = setup();
    expect(dm.ready).toBe(false);
    const m = await dm.init();
    expect(dm.ready).toBe(true);
    expect(m).toBe(dm.manifest);
    expect(dm.datasetIds().sort()).toEqual(Object.keys(pkg.files[`${BASE}manifest.json`].datasets).sort());
    expect(dm.hasDataset('roads')).toBe(true);
    expect(dm.hasDataset('coastline')).toBe(false);
    const info = dm.datasetInfo('hospitals');
    expect(info).toMatchObject({ id: 'hospitals', classification: 'REAL', file: 'hospitals.geojson', kind: 'geojson', featureCount: 3 });
    expect(info.provider).toBe(new OsmStaticProvider().name);
    expect(info.fieldClassification).toEqual({ capacity: 'CONFIGURED' });
    expect(dm.classification('shelters')).toBe('REAL');
    expect(dm.classification('nothing')).toBeNull();
    expect(dm.datasetInfo('nothing')).toBeNull();
    expect(events).toContainEqual(['data:loaded', { id: 'manifest' }]);
  });

  it('fails clearly when the manifest is missing or malformed', async () => {
    const dm = new DataManager({ baseUrl: BASE, fetchImpl: createMemoryFetch({}) });
    await expect(dm.init()).rejects.toThrow(/manifest\.json -> HTTP 404/);
    const dm2 = new DataManager({ baseUrl: BASE, fetchImpl: createMemoryFetch({ [`${BASE}manifest.json`]: { version: 1 } }) });
    await expect(dm2.init()).rejects.toThrow(/no "datasets"/);
    const dm3 = new DataManager({ baseUrl: BASE });
    dm3.fetchImpl = null;
    await expect(dm3.init()).rejects.toThrow(/no fetch/);
  });

  it('calls fetchImpl detached (window.fetch throws "Illegal invocation" when called as a method)', async () => {
    const pkg = createSyntheticPackage();
    const inner = createMemoryFetch(pkg.files);
    let thisSeen = 'unset';
    // strict-mode function: `this` is whatever the caller supplied (undefined for a detached call)
    const picky = function pickyFetch(url) {
      thisSeen = this;
      if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      return inner(url);
    };
    const dm = new DataManager({ baseUrl: BASE, fetchImpl: picky });
    await dm.init();
    await dm.getJSON('roads');
    await dm.getBinary('terrain/dem.bin');
    expect(thisSeen === undefined || thisSeen === globalThis).toBe(true);
  });

  it('names the file when a "JSON" response is actually HTML (dev-server SPA fallback)', async () => {
    const pkg = createSyntheticPackage();
    pkg.files[`${BASE}roads.geojson`] = '<!doctype html><html><body>index</body></html>';
    const dm = new DataManager({ baseUrl: BASE, fetchImpl: createMemoryFetch(pkg.files) });
    await dm.init();
    await expect(dm.getJSON('roads')).rejects.toThrow(/roads\.geojson is not valid JSON \(looks like HTML/);
    pkg.files[`${BASE}hospitals.geojson`] = '{"truncated": ';
    const dm2 = new DataManager({ baseUrl: BASE, fetchImpl: createMemoryFetch(pkg.files) });
    await dm2.init();
    await expect(dm2.getJSON('hospitals')).rejects.toThrow(/hospitals\.geojson is not valid JSON/);
  });

  it('normalises the base URL and tolerates a baseUrl without trailing slash', async () => {
    const pkg = createSyntheticPackage();
    const dm = new DataManager({ baseUrl: '/geographic_data', fetchImpl: createMemoryFetch(pkg.files) });
    expect(dm.baseUrl).toBe('/geographic_data/');
    await dm.init();
    expect(dm.hasDataset('roads')).toBe(true);
  });
});

describe('DataManager.getJSON / getBinary', () => {
  it('caches datasets, supports cache:false, release() and direct relative paths', async () => {
    const { dm, fetchImpl, events } = setup();
    await dm.init();
    const a = await dm.getJSON('roads');
    const b = await dm.getJSON('roads');
    expect(a).toBe(b);
    expect(a.features).toHaveLength(10);
    expect(fetchImpl.calls.filter((c) => c.endsWith('/roads.geojson'))).toHaveLength(1);
    expect(dm.peek('roads')).toBe(a);
    expect(events).toContainEqual(['data:loaded', { id: 'roads' }]);
    const c = await dm.getJSON('roads', { cache: false });
    expect(c).not.toBe(a);
    expect(fetchImpl.calls.filter((x) => x.endsWith('/roads.geojson'))).toHaveLength(2);
    dm.release('roads');
    expect(dm.peek('roads')).toBeUndefined();
    await dm.getJSON('roads');
    expect(fetchImpl.calls.filter((x) => x.endsWith('/roads.geojson'))).toHaveLength(3);
    const direct = await dm.getJSON('buildings/index.json');
    expect(direct.chunks).toHaveLength(4);
  });

  it('shares one request between concurrent callers', async () => {
    const { dm, fetchImpl } = setup({ fetch: { delay: () => 15 } });
    await dm.init();
    const [x, y] = await Promise.all([dm.getJSON('hospitals'), dm.getJSON('hospitals')]);
    expect(x).toBe(y);
    expect(fetchImpl.calls.filter((c) => c.endsWith('/hospitals.geojson'))).toHaveLength(1);
  });

  it('rejects unknown datasets and does not cache failures (retry succeeds)', async () => {
    const { dm, fetchImpl, pkg } = setup();
    await dm.init();
    await expect(dm.getJSON('coastline')).rejects.toThrow(/unknown dataset "coastline"/);
    const saved = fetchImpl.files.get(`${BASE}roads.geojson`);
    fetchImpl.delete(`${BASE}roads.geojson`);
    await expect(dm.getJSON('roads')).rejects.toThrow(/HTTP 404/);
    try {
      await dm.getJSON('roads');
    } catch (e) {
      expect(e.status).toBe(404);
    }
    fetchImpl.set(`${BASE}roads.geojson`, saved);
    expect((await dm.getJSON('roads')).features).toHaveLength(pkg.counts.roads);
  });

  it('getBinary returns an exactly sized ArrayBuffer, emits progress, and caches on request', async () => {
    const { dm, fetchImpl, events, pkg } = setup();
    await dm.init();
    const buf = await dm.getBinary('terrain/dem.bin');
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(pkg.grid.size * 4);
    expect(new Uint8Array(buf)).toEqual(pkg.files[`${BASE}terrain/dem.bin`]);
    const prog = events.filter((e) => e[0] === 'data:progress' && e[1].id === 'terrain/dem.bin').map((e) => e[1]);
    expect(prog.length).toBeGreaterThan(0);
    expect(prog.at(-1)).toEqual({ id: 'terrain/dem.bin', loaded: buf.byteLength, total: buf.byteLength });
    const n = fetchImpl.calls.length;
    await dm.getBinary('terrain/dem.bin');
    expect(fetchImpl.calls.length).toBe(n + 1); // not cached by default
    await dm.getBinary('terrain/surface_mask.bin', { cache: true });
    const n2 = fetchImpl.calls.length;
    const again = await dm.getBinary('terrain/surface_mask.bin', { cache: true });
    expect(fetchImpl.calls.length).toBe(n2);
    expect(again.byteLength).toBe(pkg.grid.size);
    await expect(dm.getBinary('terrain/missing.bin')).rejects.toThrow(/404/);
  });

  it('works with minimal Response-likes (arrayBuffer-only and json-only)', async () => {
    const files = {
      '/geographic_data/manifest.json': { datasets: { x: { file: 'x.json', classification: 'REAL' } } },
      '/geographic_data/x.json': { hello: 'world' },
      '/geographic_data/b.bin': new Uint8Array([1, 2, 3]),
    };
    const bytes = (v) => (v instanceof Uint8Array ? v : new TextEncoder().encode(JSON.stringify(v)));
    const arrayBufferOnly = async (url) => {
      const v = files[new URL(url, 'http://h').pathname];
      if (!v) return { ok: false, status: 404 };
      const u = bytes(v);
      return { ok: true, status: 200, arrayBuffer: async () => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) };
    };
    const jsonOnly = async (url) => {
      const v = files[new URL(url, 'http://h').pathname];
      if (!v || v instanceof Uint8Array) return { ok: false, status: 404 };
      return { ok: true, status: 200, json: async () => v };
    };
    const dm1 = new DataManager({ baseUrl: BASE, fetchImpl: arrayBufferOnly });
    await dm1.init();
    expect(await dm1.getJSON('x')).toEqual({ hello: 'world' });
    expect(new Uint8Array(await dm1.getBinary('b.bin'))).toEqual(new Uint8Array([1, 2, 3]));
    const dm2 = new DataManager({ baseUrl: BASE, fetchImpl: jsonOnly });
    await dm2.init();
    expect(await dm2.getJSON('x')).toEqual({ hello: 'world' });
  });

  it('getSimulationConfig reads seeds, treats a missing optional file as null, and caches', async () => {
    const pkg = createSyntheticPackage();
    const f = createMemoryFetch({ ...pkg.files, '/simulation_config/hospital_state.json': { classification: 'CONFIGURED', hospitals: {} } });
    const dm = new DataManager({ baseUrl: BASE, fetchImpl: f });
    await dm.init();
    expect((await dm.getSimulationConfig('hospital_state')).classification).toBe('CONFIGURED');
    expect(await dm.getSimulationConfig('population.json', { optional: true })).toBeNull();
    await dm.getSimulationConfig('hospital_state');
    expect(f.calls.filter((c) => c.endsWith('hospital_state.json'))).toHaveLength(1);
    await expect(dm.getSimulationConfig('nope')).rejects.toThrow(/404/);
  });
});

describe('DataManager.loadBuildingChunks (progressive, nearest first)', () => {
  // synthetic chunks: ids 80_94, 81_94, 80_95, 81_95 ; bboxes [79.80|79.81, 11.94|11.95, +0.01, +0.01]
  it('starts and DELIVERS chunks strictly nearest-first regardless of network timing', async () => {
    // make nearer chunks slower so completion order is the reverse of distance order
    const delays = { '80_94': 40, '81_94': 30, '80_95': 15, '81_95': 1 };
    const { dm } = setup({ fetch: { delay: (p) => { const m = /c_(\d+_\d+)\.geojson$/.exec(p); return m ? delays[m[1]] : 0; } } });
    await dm.init();
    const order = [];
    const res = await dm.loadBuildingChunks({
      centre: [79.8051, 11.9449], // inside chunk 80_94
      concurrency: 4,
      onChunk: (fc, meta, k) => { order.push([meta.id, k, fc.features.length]); },
    });
    // distance order from the centre: 80_94 (inside, 0), then 81_94 (east neighbour) vs 80_95 (north neighbour)
    expect(order[0][0]).toBe('80_94');
    expect(order.map((o) => o[1])).toEqual([0, 1, 2, 3]);
    expect(order.every((o) => o[2] === 20)).toBe(true);
    expect(res).toMatchObject({ chunks: 4, features: 80, total: 4, failed: [] });
    // the opposite corner is delivered last
    expect(order.at(-1)[0]).toBe('81_95');
  });

  it('orders by distance to the chunk (0 inside) with deterministic tie-breaking', async () => {
    const { dm } = setup();
    await dm.init();
    const ids = [];
    await dm.loadBuildingChunks({ centre: [79.8149, 11.9549], concurrency: 1, onChunk: (fc, meta) => { ids.push(meta.id); } });
    expect(ids[0]).toBe('81_95');
    expect(ids.at(-1)).toBe('80_94');
  });

  it('respects concurrency, reports progress (monotonic, ends at 100) and emits data:progress', async () => {
    let active = 0;
    let peak = 0;
    const { dm, events, fetchImpl } = setup({ fetch: { delay: () => 10 } });
    await dm.init();
    const orig = fetchImpl;
    dm.fetchImpl = async (u) => {
      if (/c_\d+_\d+\.geojson/.test(u)) {
        active++;
        peak = Math.max(peak, active);
      }
      const r = await orig(u);
      if (/c_\d+_\d+\.geojson/.test(u)) active--;
      return r;
    };
    const progress = [];
    await dm.loadBuildingChunks({ concurrency: 2, onProgress: (p) => progress.push(p) });
    expect(peak).toBe(2);
    expect(progress).toHaveLength(4);
    expect(progress.map((p) => p.loaded)).toEqual([1, 2, 3, 4]);
    expect(progress.at(-1)).toMatchObject({ loaded: 4, total: 4, features: 80, pct: 100, failed: 0 });
    for (let i = 1; i < progress.length; i++) expect(progress[i].pct).toBeGreaterThan(progress[i - 1].pct);
    const ev = events.filter((e) => e[0] === 'data:progress' && e[1].id === 'buildings');
    expect(ev.at(-1)[1]).toEqual({ id: 'buildings', loaded: 4, total: 4 });
    expect(events).toContainEqual(['data:loaded', { id: 'buildings' }]);
  });

  it('awaits async onChunk callbacks one at a time (no overlap)', async () => {
    const { dm } = setup();
    await dm.init();
    let inside = 0;
    let overlap = false;
    await dm.loadBuildingChunks({
      concurrency: 4,
      onChunk: async () => {
        inside++;
        if (inside > 1) overlap = true;
        await sleep(8);
        inside--;
      },
    });
    expect(overlap).toBe(false);
  });

  it('a failing chunk is skipped and reported; the rest still load', async () => {
    const { dm, fetchImpl } = setup();
    await dm.init();
    fetchImpl.delete(`${BASE}buildings/c_81_94.geojson`);
    const ids = [];
    const res = await dm.loadBuildingChunks({ concurrency: 2, onChunk: (fc, m) => { ids.push(m.id); } });
    expect(res.chunks).toBe(3);
    expect(res.features).toBe(60);
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].id).toBe('81_94');
    expect(ids).not.toContain('81_94');
  });

  it('maxChunks, bbox filter and abort signal', async () => {
    const { dm } = setup();
    await dm.init();
    const few = [];
    await dm.loadBuildingChunks({ centre: [79.805, 11.945], maxChunks: 2, onChunk: (fc, m) => { few.push(m.id); } });
    expect(few).toHaveLength(2);
    expect(few[0]).toBe('80_94');
    const boxed = [];
    await dm.loadBuildingChunks({ bbox: [79.805, 11.945, 79.8051, 11.9451], onChunk: (fc, m) => { boxed.push(m.id); } });
    expect(boxed).toEqual(['80_94']);
    const signal = { aborted: true };
    const r = await dm.loadBuildingChunks({ signal });
    expect(r.chunks).toBe(0);
    expect(r.failed).toHaveLength(4);
  });

  it('an onChunk exception does not stop delivery of the remaining chunks but is re-thrown at the end', async () => {
    const { dm } = setup();
    await dm.init();
    const seen = [];
    await expect(dm.loadBuildingChunks({
      concurrency: 1,
      onChunk: (fc, m, k) => {
        seen.push(k);
        if (k === 1) throw new Error('consumer failed');
      },
    })).rejects.toThrow('consumer failed');
    expect(seen).toEqual([0, 1, 2, 3]);
  });

  it('works when nothing is listening (no onChunk/onProgress) and for zero chunks', async () => {
    const { dm } = setup();
    await dm.init();
    expect((await dm.loadBuildingChunks()).chunks).toBe(4);
    const pkg = createSyntheticPackage();
    pkg.files[`${BASE}buildings/index.json`] = { chunkDeg: 0.01, total: 0, chunks: [] };
    const dm2 = new DataManager({ baseUrl: BASE, fetchImpl: createMemoryFetch(pkg.files) });
    await dm2.init();
    expect(await dm2.loadBuildingChunks()).toEqual({ chunks: 0, features: 0, failed: [], total: 0 });
  });
});

describe('DataManager.provenance', () => {
  it('lists every known dataset with classification/source/license/featureCount and marks missing ones', async () => {
    const { dm } = setup();
    await dm.init();
    const prov = dm.provenance();
    const byId = Object.fromEntries(prov.map((p) => [p.id, p]));
    expect(byId.roads).toMatchObject({
      available: true, classification: 'REAL', source: 'SYNTHETIC TEST FIXTURE', license: 'n/a (test)', featureCount: 10,
      label: 'Road network (segments)', kind: 'geojson', file: 'roads.geojson', origin: 'geographic_data',
    });
    expect(byId.buildings.fieldClassification).toEqual({ height: 'ESTIMATED', popEst: 'ESTIMATED' });
    expect(byId.hospitals.fieldClassification).toEqual({ capacity: 'CONFIGURED' });
    expect(byId.coastline).toMatchObject({ available: false, classification: null });
    for (const id of DATASET_IDS) expect(byId[id]).toBeTruthy();
    // order follows the catalogue
    const ids = prov.filter((p) => DATASET_IDS.includes(p.id)).map((p) => p.id);
    expect(ids).toEqual([...DATASET_IDS]);
    // required keys
    for (const p of prov) {
      for (const k of ['id', 'label', 'classification', 'source', 'license', 'featureCount', 'fieldClassification', 'notes']) expect(k in p).toBe(true);
    }
  });

  it('adds the DEM sub-rasters once dem.json is loaded, each with its own classification, plus config seeds', async () => {
    const { dm } = setup();
    await dm.init();
    expect(dm.provenance().some((p) => p.id.startsWith('dem.'))).toBe(false);
    await dm.getJSON('dem');
    const prov = dm.provenance();
    const byId = Object.fromEntries(prov.map((p) => [p.id, p]));
    expect(byId['dem.elevation'].classification).toBe('REAL');
    expect(byId['dem.surface'].classification).toBe('REAL');
    expect(byId['dem.landcover'].classification).toBe('REAL'); // parsed from "REAL (synthetic) - 0 where unmapped"
    expect(byId['dem.landcover'].notes).toMatch(/classification: REAL \(synthetic\)/);
    expect(byId['dem.population'].classification).toBe('ESTIMATED');
    expect(byId['simulation_config.hospital_state']).toMatchObject({ classification: 'CONFIGURED', origin: 'simulation_config' });
    expect(byId['simulation_config.population'].classification).toBe('ESTIMATED');
    expect(Object.keys(SIMULATION_CONFIG_CATALOG)).toEqual(['hospital_state', 'population']);
    expect(dm.provenance({ includeSimulationConfig: false }).some((p) => p.origin === 'simulation_config')).toBe(false);
  });

  it('catalog helpers', () => {
    expect(datasetLabel('roads')).toBe('Road network (segments)');
    expect(datasetLabel('unknown')).toBe('unknown');
    expect(Object.keys(DATASET_CATALOG).sort()).toEqual([...DATASET_IDS].sort());
    expect(DATASET_IDS).toHaveLength(16);
  });
});

describe('DataManager.use (GeoDataProvider plug-in point)', () => {
  class MunicipalProvider extends GeoDataProvider {
    constructor() {
      super({ name: 'municipal-gis-test' });
      this.loaded = [];
    }

    handles(id) {
      return id === 'hospitals' || id === 'boundaries';
    }

    async load(id) {
      this.loaded.push(id);
      return { type: 'FeatureCollection', features: [{ type: 'Feature', id: 'h-custom', properties: { id: 'h-custom', name: 'Municipal Hospital' }, geometry: { type: 'Point', coordinates: [79.8, 11.94] } }] };
    }

    describe(id) {
      return { classification: 'REAL', source: 'Municipal GIS (test)', license: 'Open Gov', featureCount: 1, notes: `custom ${id}` };
    }
  }

  it('replaces a dataset with the same shape, updates provenance, and can be unregistered', async () => {
    const { dm } = setup();
    await dm.init();
    const before = await dm.getJSON('hospitals');
    expect(before.features).toHaveLength(3);
    const p = new MunicipalProvider();
    const unregister = dm.use(p);
    expect(p.dm).toBe(dm);
    // already-cached data is not invalidated until released
    expect(await dm.getJSON('hospitals')).toBe(before);
    dm.release('hospitals');
    const after = await dm.getJSON('hospitals');
    expect(after.features[0].properties.name).toBe('Municipal Hospital');
    expect(p.loaded).toEqual(['hospitals']);
    const info = dm.datasetInfo('hospitals');
    expect(info).toMatchObject({ source: 'Municipal GIS (test)', license: 'Open Gov', provider: 'municipal-gis-test', featureCount: 1, file: 'hospitals.geojson' });
    // other datasets still served by the default provider
    expect(dm.datasetInfo('roads').provider).toBe(new OsmStaticProvider().name);
    expect((await dm.getJSON('roads')).features.length).toBe(10);
    unregister();
    dm.release('hospitals');
    expect((await dm.getJSON('hospitals')).features).toHaveLength(3);
    expect(dm.datasetInfo('hospitals').provider).toBe(new OsmStaticProvider().name);
  });

  it('can supply a dataset that is not in the manifest at all', async () => {
    const { dm } = setup();
    await dm.init();
    expect(dm.hasDataset('boundaries')).toBe(false);
    expect(dm.isAvailable('boundaries')).toBe(false);
    dm.use(new MunicipalProvider());
    expect(dm.isAvailable('boundaries')).toBe(true);
    expect((await dm.getJSON('boundaries')).features).toHaveLength(1);
    expect(dm.provenance().find((p) => p.id === 'boundaries')).toMatchObject({ available: true, classification: 'REAL', source: 'Municipal GIS (test)' });
  });

  it('the newest provider wins and invalid providers are rejected', async () => {
    const { dm } = setup();
    await dm.init();
    class A extends MunicipalProvider { async load() { return { who: 'A' }; } }
    class B extends MunicipalProvider { async load() { return { who: 'B' }; } }
    dm.use(new A());
    dm.use(new B());
    expect(await dm.getJSON('hospitals')).toEqual({ who: 'B' });
    expect(() => dm.use({})).toThrow(TypeError);
    expect(() => dm.use(null)).toThrow(TypeError);
  });

  it('a provider can serve chunks and binaries too', async () => {
    const { dm } = setup();
    await dm.init();
    class ChunkProvider extends GeoDataProvider {
      handles(id) { return id === 'buildings'; }
      async load() { return { total: 1, chunks: [{ id: 'only', file: 'virtual', bbox: [79.8, 11.9, 79.81, 11.91], count: 1 }] }; }
      async loadChunk(meta) { return { type: 'FeatureCollection', features: [{ type: 'Feature', id: 'wX', properties: { id: 'wX' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }] }; }
      handlesBinary(path) { return path === 'terrain/dem.bin'; }
      async loadBinary() { return new Uint8Array([9, 9, 9, 9]).buffer; }
    }
    dm.use(new ChunkProvider());
    const got = [];
    await dm.loadBuildingChunks({ onChunk: (fc, meta) => { got.push([meta.id, fc.features[0].id]); } });
    expect(got).toEqual([['only', 'wX']]);
    expect(new Uint8Array(await dm.getBinary('terrain/dem.bin'))).toEqual(new Uint8Array([9, 9, 9, 9]));
  });
});
