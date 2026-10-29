/**
 * GeoIndex (FOUNDATION) - `ctx.index`: spatial indexes over the REAL geographic datasets.
 *
 *   ctx.index.hospitals / shelters / facilities / landmarks   PointIndex of facility points
 *   ctx.index.buildings                                      PointIndex over the BuildingStore (lazy)
 *   ctx.index.roads                                          SegmentIndex over roads.geojson (edge i == segIndex i)
 *
 * Point items are `{id, lon, lat, name, kind, props, index}` where `props` is the feature's GeoJSON
 * `properties` object (shared, do not mutate), `kind` is `properties.kind ?? properties.tier`, and `index`
 * the feature order. Building items are `{id, index, lon, lat}` with `index` the BuildingStore index.
 *
 * Loading: the facility sets and roads need their dataset, so build them with `await index.ensure([...])`
 * (done for you by `createCoreContext`, controlled by its `parts`). A getter for something that has not been
 * ensured returns `null` (and logs one warning) - it never throws and never silently reports "nothing
 * nearby". A dataset that is missing from the manifest yields an EMPTY index (size 0) plus a warning, so
 * queries return no hits instead of crashing on partial data.
 *
 * `index.buildings` is built lazily from the BuildingStore the first time it is read and transparently
 * rebuilt when more buildings have been loaded since (rebuild cost ~50 ms per 50 k buildings).
 * `index.roadFeature(segIndex)` returns the roads.geojson feature of a SegmentIndex hit.
 *
 * No DOM, no Cesium.
 */
import { PointIndex, SegmentIndex } from '../geo/SpatialIndex.js';
import { POINT_DATASET_IDS } from './catalog.js';
import { log } from '../core/log.js';

/**
 * Convert a point FeatureCollection to PointIndex items.
 * @param {{features:Array<object>}} fc
 * @returns {Array<{id:string, lon:number, lat:number, name:string|null, kind:string|null, props:object, index:number}>}
 */
export function pointItemsFromFeatures(fc) {
  const items = [];
  const feats = (fc && fc.features) || [];
  for (let i = 0; i < feats.length; i++) {
    const f = feats[i];
    const g = f.geometry;
    if (!g || g.type !== 'Point') continue;
    const p = f.properties || {};
    items.push({
      id: String(p.id !== undefined && p.id !== null ? p.id : f.id),
      lon: g.coordinates[0],
      lat: g.coordinates[1],
      name: p.name || null,
      kind: p.kind || p.tier || null,
      props: p,
      index: i,
    });
  }
  return items;
}

/**
 * Convert a LineString FeatureCollection to SegmentIndex segments (array position == feature order).
 * @param {{features:Array<object>}} fc
 * @returns {Array<{id:string, coords:number[][], index:number}>}
 */
export function segmentsFromFeatures(fc) {
  const feats = (fc && fc.features) || [];
  const segs = new Array(feats.length);
  for (let i = 0; i < feats.length; i++) {
    const f = feats[i];
    const g = f.geometry;
    const p = f.properties || {};
    segs[i] = {
      id: String(p.id !== undefined && p.id !== null ? p.id : f.id),
      coords: g && g.type === 'LineString' ? g.coordinates : [],
      index: i,
    };
  }
  return segs;
}

/** `ctx.index`: PointIndex per facility dataset, lazy building index, SegmentIndex over roads. */
export class GeoIndex {
  /**
   * @param {{data:import('./DataManager.js').DataManager, buildings:import('./BuildingStore.js').BuildingStore}} deps
   */
  constructor({ data, buildings }) {
    this._data = data;
    this._store = buildings;
    /** @private */ this._points = new Map(); // dataset id -> PointIndex
    /** @private */ this._roads = null;
    /** @private */ this._roadFeatures = null;
    /** @private */ this._bld = null;
    /** @private */ this._bldCount = -1;
    /** @private */ this._warned = new Set();
    /** dataset ids that were requested but are not available */
    this.missing = [];
  }

  /**
   * Build indexes for the given parts: any of `hospitals, shelters, facilities, landmarks, roads` (default all).
   * Idempotent; resolves when every requested index exists.
   * @param {string[]} [names]
   * @returns {Promise<void>}
   */
  async ensure(names = [...POINT_DATASET_IDS, 'roads']) {
    await Promise.all(names.map((n) => this._ensureOne(n)));
  }

  /**
   * @private
   * @param {string} name
   */
  async _ensureOne(name) {
    const isPoints = POINT_DATASET_IDS.includes(name);
    if (!isPoints && name !== 'roads') return;
    if (isPoints ? this._points.has(name) : this._roads) return;
    if (!this._data.isAvailable(name)) {
      log.warn('GeoIndex', `dataset "${name}" is not available; index will be empty`);
      if (!this.missing.includes(name)) this.missing.push(name);
      if (isPoints) this._points.set(name, new PointIndex([]));
      else {
        this._roads = new SegmentIndex([]);
        this._roadFeatures = [];
      }
      return;
    }
    const fc = await this._data.getJSON(name);
    if (isPoints) {
      this._points.set(name, new PointIndex(pointItemsFromFeatures(fc)));
    } else {
      this._roadFeatures = fc.features || [];
      this._roads = new SegmentIndex(segmentsFromFeatures(fc));
    }
  }

  /**
   * Drop an index so the next `ensure` rebuilds it (e.g. after `dm.use(newProvider)` + `dm.release(id)`).
   * @param {string} name 'hospitals' | 'shelters' | 'facilities' | 'landmarks' | 'roads'
   */
  invalidate(name) {
    if (name === 'roads') {
      this._roads = null;
      this._roadFeatures = null;
    } else this._points.delete(name);
  }

  /** @private */
  _point(name) {
    const idx = this._points.get(name);
    if (!idx && !this._warned.has(name)) {
      this._warned.add(name);
      log.warn('GeoIndex', `index.${name} was not built: call await ctx.index.ensure(['${name}']) (or include it in createCoreContext parts)`);
    }
    return idx || null;
  }

  /** @returns {PointIndex|null} hospitals (null until ensured) */
  get hospitals() {
    return this._point('hospitals');
  }

  /** @returns {PointIndex|null} shelters (null until ensured) */
  get shelters() {
    return this._point('shelters');
  }

  /** @returns {PointIndex|null} emergency/public facilities (null until ensured) */
  get facilities() {
    return this._point('facilities');
  }

  /** @returns {PointIndex|null} landmarks (null until ensured) */
  get landmarks() {
    return this._point('landmarks');
  }

  /** @returns {SegmentIndex|null} road segments (null until ensured) */
  get roads() {
    if (!this._roads && !this._warned.has('roads')) {
      this._warned.add('roads');
      log.warn('GeoIndex', "index.roads was not built: call await ctx.index.ensure(['roads']) (or include 'roads' in createCoreContext parts)");
    }
    return this._roads;
  }

  /**
   * roads.geojson feature for a SegmentIndex `segIndex`.
   * @param {number} segIndex
   * @returns {object|null}
   */
  roadFeature(segIndex) {
    return this._roadFeatures ? this._roadFeatures[segIndex] || null : null;
  }

  /**
   * PointIndex over all currently loaded buildings (rebuilt automatically when the store grew).
   * @returns {PointIndex}
   */
  get buildings() {
    const s = this._store;
    if (!this._bld || this._bldCount !== s.count) {
      this._bld = PointIndex.fromArrays(s.lon, s.lat, { count: s.count, ids: s.ids });
      this._bldCount = s.count;
    }
    return this._bld;
  }

  /**
   * Whether an index has been built.
   * @param {string} name 'hospitals'|'shelters'|'facilities'|'landmarks'|'roads'|'buildings'
   * @returns {boolean}
   */
  has(name) {
    if (name === 'roads') return !!this._roads;
    if (name === 'buildings') return true;
    return this._points.has(name);
  }
}
