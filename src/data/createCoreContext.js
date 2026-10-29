/**
 * createCoreContext (FOUNDATION) - builds the headless part of `ctx` (ARCHITECTURE section 6) in ONE call,
 * identically in the browser (INTEGRATOR passes `fetch`) and in Node tests (`tests/helpers/nodeContext.js`
 * passes `createFsFetch(public/)`):
 *
 *   const ctx = await createCoreContext({ fetchImpl: fetch, baseUrl: '/geographic_data/', options: location.search });
 *   ctx = { region, bus, clock, data, grid, elevation, buildings, index, cache:{}, config, requestRender() }
 *
 * Arguments (all optional): `fetchImpl`, `baseUrl` (default '/geographic_data/'), `simConfigUrl`, `bus`
 * (a new EventBus when omitted), `options` (URL search string / URLSearchParams / partial config, run through
 * `parseOptions`; `options.loadAllBuildings` is also honoured), `parts`, `loadAllBuildings`, `onProgress(pct,label)`
 * (percent 0..100; also emitted as `boot:progress {stage:'core', label, pct}` on the bus).
 *
 * `parts` lists what to prepare eagerly (default `DEFAULT_PARTS`):
 *   - `'elevation'`  load the terrain package (`ctx.elevation`); the grid is ALWAYS built (from dem.json)
 *   - `'hospitals' | 'shelters' | 'facilities' | 'landmarks' | 'roads'`  load the dataset and build the
 *     matching `ctx.index.*` (PointIndex / SegmentIndex)
 *   - `'buildings'`  load ALL building chunks into `ctx.buildings` (same as `loadAllBuildings: true`)
 *   - any other dataset id (e.g. `'roadgraph'`, `'intersections'`, `'coastline'`) is preloaded into the
 *     DataManager cache so `await ctx.data.getJSON(id)` is instant afterwards
 * `ctx.buildings` is always a BuildingStore (empty unless buildings were loaded). A dataset missing from the
 * manifest degrades to an empty index/store with a logged warning rather than failing the whole context;
 * a missing manifest is fatal (nothing meaningful can run without data).
 *
 * `loadAllBuildings` may be `true` or `{centre:[lon,lat], concurrency, maxChunks}`.
 *
 * No DOM, no Cesium.
 */
import region, { CELL_METERS, SIM_BBOX } from '../config/region.js';
import { resolveOptions } from '../config/options.js';
import { EventBus } from '../core/EventBus.js';
import { SimClock } from '../core/SimClock.js';
import { createProgress } from '../core/async.js';
import { log, setLogLevel } from '../core/log.js';
import { Grid } from '../geo/Grid.js';
import { DataManager } from './DataManager.js';
import { ElevationModel } from './ElevationModel.js';
import { BuildingStore } from './BuildingStore.js';
import { GeoIndex } from './GeoIndex.js';
import { DATASET_IDS, POINT_DATASET_IDS } from './catalog.js';

/** Parts prepared when `parts` is omitted (everything except the full building load). */
export const DEFAULT_PARTS = Object.freeze(['elevation', 'hospitals', 'shelters', 'facilities', 'landmarks', 'roads']);

/**
 * Build the headless context.
 * @param {{fetchImpl?:Function, baseUrl?:string, simConfigUrl?:string, bus?:EventBus, options?:string|object,
 *   parts?:string[], loadAllBuildings?:boolean|{centre?:number[],concurrency?:number,maxChunks?:number},
 *   onProgress?:(pct:number,label?:string)=>void}} [args]
 * @returns {Promise<{region:object, bus:EventBus, clock:SimClock, data:DataManager, grid:Grid,
 *   elevation:ElevationModel|null, buildings:BuildingStore, index:GeoIndex, cache:object, config:object,
 *   requestRender:()=>void}>}
 */
export async function createCoreContext({
  fetchImpl, baseUrl, simConfigUrl, bus, options, parts, loadAllBuildings, onProgress,
} = {}) {
  const config = resolveOptions(options);
  if (config.debug && config.debug.enabled) setLogLevel('debug');
  const theBus = bus || new EventBus();
  const want = new Set(parts || DEFAULT_PARTS);
  let buildingsArg = loadAllBuildings;
  if (buildingsArg === undefined && options && typeof options === 'object') buildingsArg = options.loadAllBuildings;
  if (buildingsArg === undefined && want.has('buildings')) buildingsArg = true;

  const prog = createProgress((pct, label) => {
    if (onProgress) onProgress(pct, label);
    theBus.emit('boot:progress', { stage: 'core', label: label || '', pct });
  }, { manifest: 1, terrain: 3, datasets: 3, buildings: buildingsArg ? 6 : 0.0001 });

  const data = new DataManager({ baseUrl, simConfigUrl, fetchImpl, bus: theBus });
  prog.report('manifest', 0, 'reading data manifest');
  await data.init();
  prog.report('manifest', 100, 'manifest loaded');

  // ---- grid + elevation -------------------------------------------------------------------------
  let grid = null;
  let elevation = null;
  if (want.has('elevation')) {
    try {
      elevation = await ElevationModel.load(data, { exaggeration: config.exaggeration });
      grid = elevation.grid;
    } catch (e) {
      log.warn('createCoreContext', `terrain unavailable (${e.message}); continuing without ElevationModel`);
    }
  }
  if (!grid) {
    try {
      const demKey = data.hasDataset('dem') ? 'dem' : 'terrain/dem.json';
      grid = Grid.fromMeta(await data.getJSON(demKey));
    } catch (e) {
      log.warn('createCoreContext', `dem.json unavailable (${e.message}); using Grid.fromBBox(region.sim, ${CELL_METERS})`);
      grid = Grid.fromBBox(SIM_BBOX, CELL_METERS);
    }
  }
  prog.report('terrain', 100, 'terrain ready');

  // ---- datasets / indexes -----------------------------------------------------------------------
  const buildings = new BuildingStore(grid);
  const index = new GeoIndex({ data, buildings });
  const indexParts = [...want].filter((p) => POINT_DATASET_IDS.includes(p) || p === 'roads');
  await index.ensure(indexParts);
  const otherIds = [...want].filter((p) => DATASET_IDS.includes(p) && !indexParts.includes(p) && p !== 'buildings' && p !== 'dem');
  await Promise.all(otherIds.map(async (id) => {
    if (!data.isAvailable(id)) {
      log.warn('createCoreContext', `dataset "${id}" requested in parts but not available`);
      return;
    }
    await data.getJSON(id);
  }));
  prog.report('datasets', 100, 'datasets ready');

  // ---- buildings --------------------------------------------------------------------------------
  if (buildingsArg) {
    const o = typeof buildingsArg === 'object' ? buildingsArg : {};
    if (!data.isAvailable('buildings')) {
      log.warn('createCoreContext', 'buildings requested but dataset not available; store stays empty');
    } else {
      const idx = await data.getJSON('buildings');
      if (idx.total > 0) buildings.reserve(idx.total);
      await data.loadBuildingChunks({
        centre: o.centre,
        concurrency: o.concurrency || 6,
        maxChunks: o.maxChunks,
        onChunk: (fc) => { buildings.addChunk(fc); },
        onProgress: (p) => prog.report('buildings', p.pct, `buildings ${p.loaded}/${p.total} chunks`),
      });
      buildings.compact();
    }
  }
  prog.complete('core context ready');

  return {
    region,
    bus: theBus,
    clock: new SimClock(theBus),
    data,
    grid,
    elevation,
    buildings,
    index,
    cache: {},
    config,
    requestRender() { /* no-op in headless contexts */ },
  };
}
