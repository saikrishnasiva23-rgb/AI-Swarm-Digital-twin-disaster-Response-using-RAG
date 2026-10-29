/**
 * BuildingStore (FOUNDATION) - memory-lean column store for ALL loaded building footprints
 * (ARCHITECTURE sections 5.4 and 6.1). Renderers draw from the chunk FeatureCollections they are handed;
 * simulation/impact/inspection read from here by dense index.
 *
 * Columns (typed arrays, length >= `count`; ONLY the first `count` entries are valid):
 *   ids:string[]  lon,lat:Float64Array (footprint centroid)  heightM,areaM2,popEst:Float32Array
 *   levels:Float32Array (NaN when the building has no levels tag)  typeCode,heightSource:Uint8Array
 *   cell:Int32Array (grid cell index of the centroid, -1 outside the grid)
 * IMPORTANT: the typed arrays are re-allocated when the store grows (`addChunk`) - always read
 * `store.lon` etc. fresh, never cache the array across a load; `onChange` tells you when to refresh.
 * Call `reserve(n)` first (e.g. with `buildings/index.json.total`) to avoid re-allocation, and `compact()`
 * after loading to trim the slack.
 *
 * Footprint rings are stored once, outer ring only, as Float32 offsets from the centroid in degrees
 * (precision ~1e-11 deg, i.e. micrometres) - about 8 bytes per vertex. `ring(i)` rebuilds a CLOSED
 * `[[lon,lat],...]` ring.
 *
 * Classification of what is stored (per ARCHITECTURE 5.4): id/type/footprint/centroid REAL (type may be
 * inferred: see `typeSourceName`); `levels` REAL when tagged; `heightM` REAL only when `heightSource` is
 * 'osm:height'/'osm:levels', otherwise ESTIMATED; `areaM2` derived from real geometry; `popEst` ESTIMATED.
 * Missing numeric attributes are stored as NaN (levels/height/orientation) or 0 (popEst, areaM2 computed
 * from the ring when absent) - never invented.
 *
 * `addChunk(featureCollection)` returns `{from, to}` with `to` EXCLUSIVE (new indices are `from..to-1`);
 * features whose id is already present are skipped, as are non-polygon geometries.
 *
 * No DOM, no Cesium.
 */
import { log } from '../core/log.js';
import { polygonAreaM2, polygonCentroid } from '../geo/geom.js';

/** Building type names; the array index is the `typeCode`. */
const TYPES = Object.freeze([
  'residential', 'commercial', 'industrial', 'public', 'institutional', 'religious', 'education', 'healthcare',
  'utility', 'agricultural', 'other',
]);
const OTHER_CODE = TYPES.length - 1;
const HEIGHT_SOURCES = Object.freeze(['osm:height', 'osm:levels', 'estimated']);
const TYPE_SOURCES = Object.freeze(['osm:building', 'osm:amenity', 'inferred']);

const MIN_CAPACITY = 1024;

/** Memory-lean column store of all loaded building footprints (typed arrays + packed rings). */
export class BuildingStore {
  /**
   * @param {import('../geo/Grid.js').Grid|{grid?:import('../geo/Grid.js').Grid, capacity?:number}} [gridOrOpts]
   *   the canonical grid (for the `cell` column), or `{grid, capacity}`
   * @param {{capacity?:number}} [opts] initial capacity
   */
  constructor(gridOrOpts, opts) {
    let grid = null;
    let o = opts || {};
    if (gridOrOpts && gridOrOpts.cols !== undefined) grid = gridOrOpts;
    else if (gridOrOpts) {
      grid = gridOrOpts.grid || null;
      o = { ...gridOrOpts, ...o };
    }
    /** canonical grid used for the `cell` column (may be null) */
    this.grid = grid;
    /** number of buildings stored */
    this.count = 0;
    /** @type {string[]} */
    this.ids = [];
    this._cap = 0;
    this._ringCap = 0;
    this._ringUsed = 0;
    /** @private */ this._index = new Map();
    /** @private */ this._osmTable = [];
    /** @private */ this._osmLookup = new Map();
    /** @private */ this._names = new Map();
    /** @private */ this._facility = new Map();
    /** @private */ this._listeners = [];
    this._alloc(Math.max(MIN_CAPACITY, o.capacity | 0));
    this._ringData = new Float32Array(0);
    this._reserveRing(1);
    /** number of features skipped because their id already existed (diagnostic) */
    this.duplicatesSkipped = 0;
    /** number of features skipped because their geometry was not a polygon (diagnostic) */
    this.geometrySkipped = 0;
  }

  /** Building type names; `typeCode` indexes this array. */
  static get TYPES() {
    return TYPES;
  }

  /** Height source names; `heightSource` code indexes this array. */
  static get HEIGHT_SOURCES() {
    return HEIGHT_SOURCES;
  }

  /** Type source names ('osm:building' | 'osm:amenity' | 'inferred'). */
  static get TYPE_SOURCES() {
    return TYPE_SOURCES;
  }

  /**
   * Code of a type name ('other' when unknown).
   * @param {string} name
   * @returns {number}
   */
  static typeCodeOf(name) {
    const i = TYPES.indexOf(name);
    return i < 0 ? OTHER_CODE : i;
  }

  /**
   * Allocate/grow the column arrays to `cap` rows, preserving content.
   * @private
   * @param {number} cap
   */
  _alloc(cap) {
    const grow = (Type, old, fill) => {
      const a = new Type(cap);
      if (fill !== undefined) a.fill(fill);
      if (old) a.set(old.subarray(0, this.count));
      return a;
    };
    this.lon = grow(Float64Array, this.lon);
    this.lat = grow(Float64Array, this.lat);
    this.heightM = grow(Float32Array, this.heightM, NaN);
    this.areaM2 = grow(Float32Array, this.areaM2);
    this.popEst = grow(Float32Array, this.popEst);
    this.levels = grow(Float32Array, this.levels, NaN);
    this.orientationDeg = grow(Float32Array, this.orientationDeg, NaN);
    this.typeCode = grow(Uint8Array, this.typeCode);
    this.heightSource = grow(Uint8Array, this.heightSource);
    this.typeSource = grow(Uint8Array, this.typeSource);
    this.osmBuilding = grow(Uint16Array, this.osmBuilding, 0);
    this.cell = grow(Int32Array, this.cell, -1);
    this.ringStart = grow(Uint32Array, this.ringStart);
    this.ringLen = grow(Uint16Array, this.ringLen);
    this._cap = cap;
  }

  /**
   * Ensure room for at least `n` buildings in total (use `index.total` before loading chunks).
   * @param {number} n
   */
  reserve(n) {
    if (n > this._cap) this._alloc(n);
  }

  /**
   * Trim the column arrays to exactly `count` rows (call after the last chunk to free slack memory).
   */
  compact() {
    if (this._cap === this.count || this.count === 0) return;
    this._alloc(this.count);
    if (this._ringData.length > this._ringUsed * 2) {
      this._ringData = this._ringData.slice(0, this._ringUsed * 2);
      this._ringCap = this._ringUsed;
    }
  }

  /** @private */
  _reserveRing(extraVerts) {
    const need = (this._ringUsed + extraVerts) * 2;
    if (need <= this._ringData.length) return;
    const next = new Float32Array(Math.max(need, Math.ceil(this._ringData.length * 1.5), 4096));
    next.set(this._ringData.subarray(0, this._ringUsed * 2));
    this._ringData = next;
    this._ringCap = next.length / 2;
  }

  /**
   * @private
   * @param {string|null|undefined} s osm building tag
   * @returns {number} index into the string table + 1 (0 = none)
   */
  _osmCode(s) {
    if (s === null || s === undefined || s === '') return 0;
    let c = this._osmLookup.get(s);
    if (c === undefined) {
      if (this._osmTable.length >= 65534) return 0;
      this._osmTable.push(s);
      c = this._osmTable.length; // 1-based
      this._osmLookup.set(s, c);
    }
    return c;
  }

  /**
   * Append the polygon features of a GeoJSON FeatureCollection.
   * @param {{features:Array<{id?:string, properties?:object, geometry:{type:string, coordinates:*}}>}} fc
   * @returns {{from:number, to:number}} new indices are `from .. to-1` (`to` exclusive)
   */
  addChunk(fc) {
    const features = (fc && fc.features) || [];
    const from = this.count;
    if (from + features.length > this._cap) {
      this._alloc(Math.max(from + features.length, Math.ceil(this._cap * 1.5)));
    }
    for (let k = 0; k < features.length; k++) this._addFeature(features[k]);
    const to = this.count;
    if (to > from) this._notify({ from, to, count: to });
    return { from, to };
  }

  /** @private */
  _addFeature(f) {
    const g = f && f.geometry;
    let ring = null;
    if (g && g.type === 'Polygon') ring = g.coordinates[0];
    else if (g && g.type === 'MultiPolygon') ring = g.coordinates[0] && g.coordinates[0][0];
    if (!ring || ring.length < 4) {
      this.geometrySkipped++;
      return;
    }
    const p = f.properties || {};
    const id = String(p.id !== undefined && p.id !== null ? p.id : f.id);
    if (this._index.has(id)) {
      this.duplicatesSkipped++;
      return;
    }
    const i = this.count;
    const cen = Array.isArray(p.centroid) && Number.isFinite(p.centroid[0]) ? p.centroid : polygonCentroid(ring);
    this.ids[i] = id;
    this._index.set(id, i);
    this.lon[i] = cen[0];
    this.lat[i] = cen[1];
    this.heightM[i] = Number.isFinite(p.height) ? p.height : NaN;
    this.levels[i] = Number.isFinite(p.levels) ? p.levels : NaN;
    this.areaM2[i] = Number.isFinite(p.areaM2) ? p.areaM2 : polygonAreaM2(ring);
    this.popEst[i] = Number.isFinite(p.popEst) ? p.popEst : 0;
    this.orientationDeg[i] = Number.isFinite(p.orientationDeg) ? p.orientationDeg : NaN;
    this.typeCode[i] = BuildingStore.typeCodeOf(p.type);
    const hs = HEIGHT_SOURCES.indexOf(p.heightSource);
    this.heightSource[i] = hs < 0 ? 2 : hs;
    const ts = TYPE_SOURCES.indexOf(p.typeSource);
    this.typeSource[i] = ts < 0 ? 2 : ts;
    this.osmBuilding[i] = this._osmCode(p.osmBuilding);
    this.cell[i] = this.grid ? this.grid.cellIndex(cen[0], cen[1]) : -1;
    if (p.name) this._names.set(i, p.name);
    if (p.facilityId) this._facility.set(i, p.facilityId);

    // ring: drop the closing vertex, store offsets from the centroid
    let n = ring.length;
    if (ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1]) n--;
    if (n > 65535) n = 65535;
    this._reserveRing(n);
    this.ringStart[i] = this._ringUsed;
    this.ringLen[i] = n;
    const rd = this._ringData;
    let o = this._ringUsed * 2;
    for (let v = 0; v < n; v++) {
      rd[o++] = ring[v][0] - cen[0];
      rd[o++] = ring[v][1] - cen[1];
    }
    this._ringUsed += n;
    this.count = i + 1;
  }

  /**
   * Dense index of a building id, or -1.
   * @param {string} id
   * @returns {number}
   */
  indexOf(id) {
    const i = this._index.get(String(id));
    return i === undefined ? -1 : i;
  }

  /**
   * Whether an id is stored.
   * @param {string} id
   * @returns {boolean}
   */
  has(id) {
    return this._index.has(String(id));
  }

  /**
   * Footprint (outer ring) as a CLOSED `[[lon,lat],...]` ring.
   * @param {number} i dense index
   * @returns {number[][]}
   */
  ring(i) {
    const n = this.ringLen[i];
    const s = this.ringStart[i] * 2;
    const rd = this._ringData;
    const cx = this.lon[i];
    const cy = this.lat[i];
    const out = new Array(n + 1);
    for (let v = 0; v < n; v++) out[v] = [cx + rd[s + 2 * v], cy + rd[s + 2 * v + 1]];
    out[n] = out[0].slice();
    return out;
  }

  /**
   * Bounding box `[w,s,e,n]` of a footprint.
   * @param {number} i
   * @returns {number[]}
   */
  bboxOf(i) {
    const n = this.ringLen[i];
    const s = this.ringStart[i] * 2;
    const rd = this._ringData;
    let w = Infinity;
    let so = Infinity;
    let e = -Infinity;
    let no = -Infinity;
    for (let v = 0; v < n; v++) {
      const dx = rd[s + 2 * v];
      const dy = rd[s + 2 * v + 1];
      if (dx < w) w = dx;
      if (dx > e) e = dx;
      if (dy < so) so = dy;
      if (dy > no) no = dy;
    }
    return [this.lon[i] + w, this.lat[i] + so, this.lon[i] + e, this.lat[i] + no];
  }

  /**
   * Type name of building `i`.
   * @param {number} i
   * @returns {string}
   */
  typeName(i) {
    return TYPES[this.typeCode[i]];
  }

  /**
   * Height source name of building `i` ('osm:height' | 'osm:levels' | 'estimated').
   * @param {number} i
   * @returns {string}
   */
  heightSourceName(i) {
    return HEIGHT_SOURCES[this.heightSource[i]];
  }

  /**
   * Type source name of building `i` ('osm:building' | 'osm:amenity' | 'inferred').
   * @param {number} i
   * @returns {string}
   */
  typeSourceName(i) {
    return TYPE_SOURCES[this.typeSource[i]];
  }

  /**
   * Attributes of building `i` as a plain object using the ARCHITECTURE 5.4 property names
   * (`levels`/`orientationDeg`/`height` are null when unknown).
   * @param {number} i
   * @returns {{id:string,type:string,typeSource:string,osmBuilding:string|null,name:string|null,levels:number|null,
   *   height:number|null,heightSource:string,areaM2:number,centroid:number[],orientationDeg:number|null,
   *   popEst:number,facilityId:string|null,index:number}}
   */
  getProps(i) {
    if (!(i >= 0 && i < this.count)) throw new RangeError(`BuildingStore.getProps: index ${i} out of range (count ${this.count})`);
    const lv = this.levels[i];
    const h = this.heightM[i];
    const o = this.orientationDeg[i];
    const oc = this.osmBuilding[i];
    return {
      id: this.ids[i],
      type: TYPES[this.typeCode[i]],
      typeSource: TYPE_SOURCES[this.typeSource[i]],
      osmBuilding: oc ? this._osmTable[oc - 1] : null,
      name: this._names.get(i) || null,
      levels: lv === lv ? lv : null,
      height: h === h ? h : null,
      heightSource: HEIGHT_SOURCES[this.heightSource[i]],
      areaM2: this.areaM2[i],
      centroid: [this.lon[i], this.lat[i]],
      orientationDeg: o === o ? o : null,
      popEst: this.popEst[i],
      facilityId: this._facility.get(i) || null,
      index: i,
    };
  }

  /**
   * Rebuild a GeoJSON Polygon Feature for building `i` (properties as `getProps`).
   * @param {number} i
   * @returns {{type:'Feature', id:string, properties:object, geometry:{type:'Polygon', coordinates:number[][][]}}}
   */
  toFeature(i) {
    const props = this.getProps(i);
    return { type: 'Feature', id: props.id, properties: props, geometry: { type: 'Polygon', coordinates: [this.ring(i)] } };
  }

  /**
   * Summary of what is loaded.
   * @returns {{count:number, byType:Object<string,number>, totalPopEst:number, heightSources:Object<string,number>}}
   */
  stats() {
    const byType = {};
    const heightSources = {};
    for (const t of TYPES) byType[t] = 0;
    for (const h of HEIGHT_SOURCES) heightSources[h] = 0;
    let pop = 0;
    for (let i = 0; i < this.count; i++) {
      byType[TYPES[this.typeCode[i]]]++;
      heightSources[HEIGHT_SOURCES[this.heightSource[i]]]++;
      pop += this.popEst[i];
    }
    return { count: this.count, byType, totalPopEst: pop, heightSources };
  }

  /**
   * Subscribe to growth. The callback runs after every `addChunk` that added buildings.
   * @param {(e:{from:number,to:number,count:number})=>void} cb
   * @returns {() => void} unsubscribe
   */
  onChange(cb) {
    this._listeners = [...this._listeners, cb];
    return () => {
      this._listeners = this._listeners.filter((f) => f !== cb);
    };
  }

  /** @private */
  _notify(e) {
    for (const cb of this._listeners) {
      try {
        cb(e);
      } catch (err) {
        log.error('BuildingStore', 'onChange listener threw:', err);
      }
    }
  }
}
