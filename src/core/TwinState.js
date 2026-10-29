/**
 * TwinState (FOUNDATION) - ARCHITECTURE section 9: the single source of truth for dynamic state.
 *
 * `createTwinState({grid, buildingCount, edgeCount})` allocates every typed array once. Renderers/UI READ
 * it; only ENGINE/IMPACT/NETWORK write it (through TwinEngine). Typed arrays are mutated in place;
 * `state.version` increments per update; the `dirty` lists tell renderers which buildings/roads to recolour.
 *
 * Classification of what lives here: `fields.*` hazards / risk / exposure are SIMULATED;
 * `fields.populationDensity` is ESTIMATED (static, from the DEM package); the three `*Susceptibility`
 * fields are ESTIMATED static baselines derived from real terrain; hospital/shelter capacities are
 * CONFIGURED; overrides are EXTERNAL.
 *
 * Helpers exported here:
 *   - `DirtyList`                   dedup'd dirty index list ({idx,count,full,reset(),mark(i),markAll()})
 *   - `CHANGED_NONE`, `CHANGED_ALL` frozen ChangedFlags; `newChanged()`, `mergeChanged()`, `anyChanged()`
 *   - `resetDirty(state)`           clear both dirty lists (called by the engine after renderers consumed them)
 *   - `resetDynamicState(state)`    zero all scenario-driven data (keeps static baselines and overrides)
 *   - `resizeBuildingState(state,n)`  grow/shrink the per-building arrays when more chunks have loaded
 *     (arrays are REPLACED: renderers must read `state.buildings.*` fresh on every update, never cache them)
 *
 * No DOM, no Cesium.
 */

/** The ChangedFlags keys (ARCHITECTURE section 8), in canonical order. */
export const CHANGED_KEYS = Object.freeze([
  'scenario', 'fields', 'buildings', 'roads', 'hospitals', 'shelters', 'facilities', 'zones', 'evacuation',
  'summary', 'overrides',
]);

/**
 * @param {boolean} v
 * @returns {Object<string,boolean>}
 */
function flagsOf(v) {
  const o = {};
  for (const k of CHANGED_KEYS) o[k] = v;
  return o;
}

/** Frozen ChangedFlags with every flag false. Never mutate; use {@link newChanged}. */
export const CHANGED_NONE = Object.freeze(flagsOf(false));
/** Frozen ChangedFlags with every flag true (full refresh; dispatched to a layer when it becomes visible). */
export const CHANGED_ALL = Object.freeze(flagsOf(true));

/**
 * Fresh mutable ChangedFlags.
 * @param {Partial<Record<string,boolean>>|boolean} [init] `true` => all set; object => those keys set
 * @returns {Object<string,boolean>}
 */
export function newChanged(init) {
  const o = flagsOf(init === true);
  if (init && typeof init === 'object') for (const k of CHANGED_KEYS) if (init[k]) o[k] = true;
  return o;
}

/**
 * OR `src` into `target` (in place).
 * @param {Object<string,boolean>} target mutable flags
 * @param {Object<string,boolean>} src
 * @returns {Object<string,boolean>} target
 */
export function mergeChanged(target, src) {
  for (const k of CHANGED_KEYS) if (src[k]) target[k] = true;
  return target;
}

/**
 * @param {Object<string,boolean>} flags
 * @returns {boolean} true when any flag is set
 */
export function anyChanged(flags) {
  for (const k of CHANGED_KEYS) if (flags[k]) return true;
  return false;
}

/**
 * Dirty index list with de-duplication. Capacity equals the number of items (`mark(i)` of the same `i`
 * twice stores it once), so it can never overflow. `full === true` means "everything changed" and the
 * individual indices are not tracked.
 */
export class DirtyList {
  /**
   * @param {number} capacity number of items that can be marked (indices 0..capacity-1)
   */
  constructor(capacity) {
    const n = Math.max(0, capacity | 0);
    /** dirty indices, valid in [0,count) when !full */
    this.idx = new Uint32Array(n);
    /** number of valid entries in `idx` */
    this.count = 0;
    /** everything changed (indices are not tracked while true) */
    this.full = false;
    /** @private de-dup flags */
    this._seen = new Uint8Array(n);
  }

  /** @returns {number} capacity */
  get capacity() {
    return this.idx.length;
  }

  /** @returns {boolean} true when nothing is marked */
  get isEmpty() {
    return !this.full && this.count === 0;
  }

  /**
   * Mark item `i` dirty (ignored when out of range or already marked or `full`).
   * @param {number} i
   */
  mark(i) {
    if (this.full || i < 0 || i >= this.idx.length || this._seen[i]) return;
    this._seen[i] = 1;
    this.idx[this.count++] = i;
  }

  /** Mark everything dirty. */
  markAll() {
    this.full = true;
  }

  /** Clear the list. */
  reset() {
    if (this.full) this._seen.fill(0);
    else for (let k = 0; k < this.count; k++) this._seen[this.idx[k]] = 0;
    this.count = 0;
    this.full = false;
  }

  /**
   * Visit every dirty index (all `capacity` indices when `full`).
   * @param {(i:number)=>void} cb
   */
  forEach(cb) {
    if (this.full) for (let i = 0; i < this.idx.length; i++) cb(i);
    else for (let k = 0; k < this.count; k++) cb(this.idx[k]);
  }

  /**
   * Re-allocate for a new capacity, preserving marks that still fit.
   * @param {number} capacity
   */
  resize(capacity) {
    const n = Math.max(0, capacity | 0);
    if (n === this.idx.length) return;
    const old = this.idx;
    const oldCount = this.count;
    const wasFull = this.full;
    this.idx = new Uint32Array(n);
    this._seen = new Uint8Array(n);
    this.count = 0;
    this.full = wasFull;
    if (!wasFull) for (let k = 0; k < oldCount; k++) if (old[k] < n) this.mark(old[k]);
  }
}

/** Names of the per-grid scalar fields allocated under `state.fields` (excluding `risk`). */
export const FIELD_NAMES = Object.freeze([
  'floodDepth', 'tsunamiDepth', 'quakeMMI', 'quakePGA', 'landslideDepth', 'windSpeed', 'rainRate', 'surgeDepth',
  'hazard', 'populationDensity', 'populationExposed', 'floodSusceptibility', 'landslideSusceptibility',
  'tsunamiSusceptibility',
]);
/** Names of the `state.fields.risk.*` layers (== RiskMode values). */
export const RISK_FIELD_NAMES = Object.freeze([
  'overall', 'flood', 'infrastructure', 'population', 'road', 'hospital', 'shelter',
]);
/** Fields that hold static baselines and are NOT cleared by {@link resetDynamicState}. */
export const STATIC_FIELD_NAMES = Object.freeze([
  'populationDensity', 'floodSusceptibility', 'landslideSusceptibility', 'tsunamiSusceptibility',
]);

/**
 * A fresh `state.summary` (STANDBY, all zeros).
 * @returns {object}
 */
export function emptySummary() {
  return {
    riskLevel: 0,
    riskScore: 0,
    affectedAreaKm2: 0,
    affectedPopulation: 0,
    exposedPopulation: 0,
    buildingsExposed: 0,
    buildingsDamaged: { minor: 0, moderate: 0, severe: 0, collapsed: 0 },
    roadsBlocked: 0,
    roadsRestricted: 0,
    roadsFlooded: 0,
    hospitalsAffected: 0,
    hospitalsOperational: 0,
    sheltersSafe: 0,
    sheltersUnsafe: 0,
    maxFloodDepthM: 0,
    waterLevelM: 0,
    maxMMI: 0,
    maxWindMs: 0,
    status: 'STANDBY',
    narrative: '',
  };
}

/**
 * @returns {object} an empty `state.overrides`
 */
function emptyOverrides() {
  return {
    roads: new Map(),
    traffic: new Map(),
    buildings: new Map(),
    hospitals: new Map(),
    shelters: new Map(),
    zones: null,
    populationImpact: null,
    routes: null,
  };
}

/**
 * @param {number} n
 * @returns {object} `state.buildings` block for n buildings
 */
function allocBuildings(n) {
  return {
    n,
    exposure: new Float32Array(n),
    hazardValue: new Float32Array(n),
    damage: new Uint8Array(n),
    risk: new Uint8Array(n),
    affectedPop: new Float32Array(n),
    dirty: new DirtyList(n),
  };
}

/**
 * @param {number} n
 * @returns {object} `state.roads` block for n road edges
 */
function allocRoads(n) {
  const speedFactor = new Float32Array(n);
  speedFactor.fill(1);
  return {
    n,
    status: new Uint8Array(n),
    cause: new Uint8Array(n),
    traffic: new Uint8Array(n),
    risk: new Uint8Array(n),
    hazardDepth: new Float32Array(n),
    speedFactor,
    manualBlock: new Uint8Array(n),
    dirty: new DirtyList(n),
  };
}

/**
 * Allocate the TwinState.
 * @param {{grid:{size:number}, buildingCount?:number, edgeCount?:number}} args `grid` is the canonical Grid
 *   (only `grid.size` is read); `buildingCount` the expected number of buildings (may be grown later with
 *   {@link resizeBuildingState}); `edgeCount` the number of road edges (== roads.geojson feature count).
 * @returns {object} the TwinState (see ARCHITECTURE section 9)
 */
export function createTwinState({ grid, buildingCount = 0, edgeCount = 0 }) {
  if (!grid || !(grid.size > 0)) throw new Error('createTwinState: grid with size>0 is required');
  const size = grid.size;
  const fields = {};
  for (const k of FIELD_NAMES) fields[k] = new Float32Array(size);
  fields.risk = {};
  for (const k of RISK_FIELD_NAMES) fields.risk[k] = new Float32Array(size);

  return {
    version: 0,
    time: { tSec: 0, durationSec: 0, playing: false, speed: 1 },
    scenario: null,
    fields,
    buildings: allocBuildings(Math.max(0, buildingCount | 0)),
    roads: allocRoads(Math.max(0, edgeCount | 0)),
    hospitals: new Map(),
    shelters: new Map(),
    facilities: new Map(),
    zones: [],
    evacuation: { origins: [], routes: [], planVersion: 0, lastReplanReason: null },
    summary: emptySummary(),
    overrides: emptyOverrides(),
  };
}

/**
 * Clear the dirty lists of buildings and roads (call after every renderer consumed them).
 * @param {object} state TwinState
 */
export function resetDirty(state) {
  state.buildings.dirty.reset();
  state.roads.dirty.reset();
}

/**
 * Zero every scenario-driven value: hazard fields, risk, exposure, per-building and per-road state, zones,
 * evacuation, summary; scenario -> null. Keeps static baselines (population density, susceptibilities),
 * facility Maps and `overrides`. Marks buildings/roads dirty (full) so renderers recolour to the baseline.
 * `version` is incremented so subscribers notice.
 * @param {object} state TwinState
 * @returns {object} state
 */
export function resetDynamicState(state) {
  const f = state.fields;
  for (const k of FIELD_NAMES) if (!STATIC_FIELD_NAMES.includes(k)) f[k].fill(0);
  for (const k of RISK_FIELD_NAMES) f.risk[k].fill(0);
  const b = state.buildings;
  b.exposure.fill(0);
  b.hazardValue.fill(0);
  b.damage.fill(0);
  b.risk.fill(0);
  b.affectedPop.fill(0);
  const r = state.roads;
  r.status.fill(0);
  r.cause.fill(0);
  r.traffic.fill(0);
  r.risk.fill(0);
  r.hazardDepth.fill(0);
  r.speedFactor.fill(1);
  // manualBlock belongs to operator overrides and is intentionally kept
  b.dirty.reset();
  b.dirty.markAll();
  r.dirty.reset();
  r.dirty.markAll();
  state.scenario = null;
  state.zones = [];
  state.evacuation = { origins: [], routes: [], planVersion: state.evacuation.planVersion, lastReplanReason: null };
  state.summary = emptySummary();
  state.time.tSec = 0;
  state.time.playing = false;
  state.version++;
  return state;
}

/**
 * Change the number of buildings tracked by the state (progressive loading appends buildings). Existing
 * entries are preserved; new entries are zero; the dirty list is re-created with the new capacity and
 * marked `full`. All per-building arrays are REPLACED, so renderers must not cache them across updates.
 * @param {object} state TwinState
 * @param {number} n new building count
 * @returns {object} `state.buildings`
 */
export function resizeBuildingState(state, n) {
  const next = Math.max(0, n | 0);
  const b = state.buildings;
  if (next === b.n) return b;
  const m = Math.min(next, b.n);
  const grow = (A, old) => {
    const a = new A(next);
    a.set(old.subarray(0, m));
    return a;
  };
  b.exposure = grow(Float32Array, b.exposure);
  b.hazardValue = grow(Float32Array, b.hazardValue);
  b.damage = grow(Uint8Array, b.damage);
  b.risk = grow(Uint8Array, b.risk);
  b.affectedPop = grow(Float32Array, b.affectedPop);
  b.n = next;
  b.dirty = new DirtyList(next);
  b.dirty.markAll();
  return b;
}

/**
 * Total bytes held by the typed arrays of a state (diagnostics / tests).
 * @param {object} state TwinState
 * @returns {number}
 */
export function stateByteSize(state) {
  let total = 0;
  const add = (o) => {
    for (const v of Object.values(o)) {
      if (ArrayBuffer.isView(v)) total += v.byteLength;
      else if (v instanceof DirtyList) total += v.idx.byteLength + v._seen.byteLength;
      else if (v && typeof v === 'object' && !(v instanceof Map) && !Array.isArray(v)) add(v);
    }
  };
  add(state.fields);
  add(state.buildings);
  add(state.roads);
  return total;
}
