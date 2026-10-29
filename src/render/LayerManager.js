/**
 * LayerManager (FOUNDATION) - `ctx.layers`, ARCHITECTURE section 12.1. DOM/Cesium free (it only touches
 * `localStorage`, guarded by `typeof` and try/catch, and degrades to in-memory state without it).
 *
 *   const layers = new LayerManager(ctx);
 *   layers.register(layer);                       // restores persisted visibility (or defaultVisible)
 *   layers.setVisible('roads', false);            // persisted, emits layer:visibility, queued if not loaded yet
 *   layers.toggle('roads');
 *   await layers.loadAll({ concurrency: 3, onProgress });   // loads layers (by `order`), progress 0..100
 *   layers.dispatchState(state, changed);         // -> onState of every VISIBLE + LOADED layer
 *   layers.list() / get(id) / listByGroup() / visibility()
 *
 * Behaviour (all covered by tests/foundation/layerManager.test.js):
 *  - Visibility is persisted per layer id in localStorage under `storageKey` (default
 *    `puducherry-twin:layers:v1`), every access in try/catch; URL overrides `?layers=a,b` (exact visible set)
 *    and `?hide=a,b` (from `ctx.config`) win over storage and are not persisted.
 *  - Asking a layer to show before it has loaded is queued by the layer (see TwinLayer) and applied once;
 *    the `layer:visibility {id, visible}` event is emitted exactly once per real change, from any path
 *    (manager API or direct `layer.show()`).
 *  - `dispatchState` only reaches visible+loaded layers; a layer that becomes visible (or finishes loading
 *    while visible) gets the latest state replayed with CHANGED_ALL. `lastState` keeps the most recent state.
 *  - `loadAll` loads layers in `order`, `concurrency` at a time; a layer whose `requires` dataset is not
 *    available is SKIPPED with a warning toast; a layer that throws is reported (`error` + `toast` events)
 *    without stopping the others. It emits `boot:progress {stage:'layers',label,pct}` (pct 0..100) and
 *    `layer:loaded {id}` after each layer, and resolves `{loaded:[ids], failed:[{id,error}], skipped:[{id,missing}]}`.
 *  - A throwing `onState`/`onTime` is contained (logged + `error` event).
 *
 * Events: `layer:visibility {id,visible}`, `layer:mode {id,mode}`, `layer:loaded {id}` (extra),
 * `boot:progress`, `toast {level,message}`, `error {source,error}`.
 */
import { LAYER_GROUPS, LAYER_META } from '../config/layers.js';
import { runPool } from '../core/async.js';
import { log } from '../core/log.js';

export { LAYER_GROUPS, LAYER_META };

/** Default localStorage key for persisted visibility. */
export const LAYER_STORAGE_KEY = 'puducherry-twin:layers:v1';

/**
 * @returns {Storage|null} localStorage when usable, else null
 */
function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** `ctx.layers`: layer registry, persisted visibility, state dispatch and concurrency-limited loading. */
export class LayerManager {
  /**
   * @param {object} ctx application context (`ctx.bus` optional, `ctx.config.layers/hide` optional)
   * @param {{storageKey?:string, persist?:boolean, storage?:{getItem:Function,setItem:Function}|null}} [opts]
   *   `storage` injects a storage object (tests); `persist:false` disables persistence
   */
  constructor(ctx, opts = {}) {
    this.ctx = ctx;
    /** @private */ this._layers = new Map();
    /** @private */ this._persist = opts.persist !== false;
    /** @private */ this._key = opts.storageKey || LAYER_STORAGE_KEY;
    /** @private */ this._storage = opts.storage !== undefined ? opts.storage : defaultStorage();
    /** @private */ this._stored = this._readStored();
    /** @private */ this._last = new Map(); // id -> last emitted visibility
    const cfg = (ctx && ctx.config) || {};
    /** @private visibility forced by URL parameters */
    this._overrides = new Map();
    if (Array.isArray(cfg.layers)) this._exactSet = new Set(cfg.layers);
    else this._exactSet = null;
    if (Array.isArray(cfg.hide)) for (const id of cfg.hide) this._overrides.set(id, false);
    /** latest TwinState passed to dispatchState (replayed to layers that become visible) */
    this.lastState = null;
  }

  /** @private */
  get _bus() {
    return this.ctx && this.ctx.bus ? this.ctx.bus : null;
  }

  /** @private */
  _emit(evt, payload) {
    const b = this._bus;
    if (b) b.emit(evt, payload);
  }

  /** @private */
  _readStored() {
    if (!this._persist || !this._storage) return {};
    try {
      const raw = this._storage.getItem(this._key);
      if (!raw) return {};
      const o = JSON.parse(raw);
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch {
      return {};
    }
  }

  /** @private */
  _writeStored() {
    if (!this._persist || !this._storage) return;
    try {
      this._storage.setItem(this._key, JSON.stringify(this._stored));
    } catch {
      /* storage may be full/blocked: visibility still works in memory */
    }
  }

  /**
   * Register a layer. Its `visible` flag is initialised from (in priority order) URL overrides, persisted
   * storage, then `defaultVisible`.
   * @param {import('./TwinLayer.js').TwinLayer} layer
   * @returns {import('./TwinLayer.js').TwinLayer} the layer
   */
  register(layer) {
    if (!layer || !layer.id) throw new Error('LayerManager.register: layer with an id is required');
    if (this._layers.has(layer.id)) throw new Error(`LayerManager.register: duplicate layer id "${layer.id}"`);
    let v = layer.defaultVisible;
    if (typeof this._stored[layer.id] === 'boolean') v = this._stored[layer.id];
    if (this._exactSet) v = this._exactSet.has(layer.id);
    if (this._overrides.has(layer.id)) v = this._overrides.get(layer.id);
    layer.visible = !!v;
    layer._manager = this;
    this._layers.set(layer.id, layer);
    this._last.set(layer.id, layer.visible);
    return layer;
  }

  /**
   * Remove and dispose a layer.
   * @param {string} id
   * @returns {boolean} whether it existed
   */
  unregister(id) {
    const layer = this._layers.get(id);
    if (!layer) return false;
    this._layers.delete(id);
    this._last.delete(id);
    layer._manager = null;
    try {
      layer.dispose();
    } catch (e) {
      log.warn('LayerManager', `dispose of "${id}" threw:`, e);
    }
    return true;
  }

  /**
   * @param {string} id
   * @returns {import('./TwinLayer.js').TwinLayer|undefined}
   */
  get(id) {
    return this._layers.get(id);
  }

  /**
   * @param {string} id
   * @returns {boolean}
   */
  has(id) {
    return this._layers.has(id);
  }

  /**
   * All layers sorted by `order` then id.
   * @returns {import('./TwinLayer.js').TwinLayer[]}
   */
  list() {
    return [...this._layers.values()].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /**
   * Registered layers grouped in panel order (LAYER_GROUPS first, unknown groups appended).
   * @returns {Array<{id:string,label:string,order:number,layers:import('./TwinLayer.js').TwinLayer[]}>}
   */
  listByGroup() {
    const sorted = this.list();
    const out = [];
    for (const g of LAYER_GROUPS) {
      const layers = sorted.filter((l) => l.group === g.id);
      if (layers.length) out.push({ id: g.id, label: g.label, order: g.order, layers });
    }
    const known = new Set(LAYER_GROUPS.map((g) => g.id));
    const extra = [...new Set(sorted.filter((l) => !known.has(l.group)).map((l) => l.group))];
    extra.forEach((gid, i) => out.push({ id: gid, label: gid, order: 100 + i, layers: sorted.filter((l) => l.group === gid) }));
    return out;
  }

  /**
   * Current visibility of a layer.
   * @param {string} id
   * @returns {boolean} false for unknown ids
   */
  isVisible(id) {
    const l = this._layers.get(id);
    return !!l && l.visible;
  }

  /**
   * Visibility map `{id: boolean}` of all registered layers (for the API `getMapState`).
   * @returns {Object<string,boolean>}
   */
  visibility() {
    const o = {};
    for (const l of this.list()) o[l.id] = l.visible;
    return o;
  }

  /**
   * Show/hide a layer. Persists the choice, emits `layer:visibility`, and queues the change if the layer is
   * still loading. Unknown ids return false.
   * @param {string} id
   * @param {boolean} visible
   * @returns {boolean} whether the layer exists
   */
  setVisible(id, visible) {
    const l = this._layers.get(id);
    if (!l) return false;
    l.setVisible(!!visible);
    return true;
  }

  /**
   * Toggle a layer.
   * @param {string} id
   * @returns {boolean} the new visibility (false for unknown ids)
   */
  toggle(id) {
    const l = this._layers.get(id);
    if (!l) return false;
    l.setVisible(!l.visible);
    return l.visible;
  }

  /**
   * Called by TwinLayer whenever `visible` really changed: persist + emit once.
   * @param {import('./TwinLayer.js').TwinLayer} layer
   */
  layerVisibilityChanged(layer) {
    if (this._last.get(layer.id) === layer.visible) return;
    this._last.set(layer.id, layer.visible);
    this._stored[layer.id] = layer.visible;
    this._writeStored();
    this._emit('layer:visibility', { id: layer.id, visible: layer.visible });
  }

  /**
   * Set a layer's mode (e.g. risk mode for the heat-map): calls `layer.setMode(mode)` when it exists and
   * emits `layer:mode {id, mode}`.
   * @param {string} id
   * @param {string} mode
   * @returns {boolean} whether the layer exists
   */
  setMode(id, mode) {
    const l = this._layers.get(id);
    if (!l) return false;
    if (typeof l.setMode === 'function') l._guard('setMode', () => l.setMode(mode));
    this._emit('layer:mode', { id, mode });
    return true;
  }

  /**
   * Load layers with limited concurrency, in `order`. See the file header for the result/events.
   * @param {{concurrency?:number, ids?:string[], onProgress?:(pct:number,label?:string)=>void}} [opts]
   * @returns {Promise<{loaded:string[], failed:Array<{id:string,error:*}>, skipped:Array<{id:string,missing:string[]}>}>}
   */
  async loadAll({ concurrency = 3, ids, onProgress } = {}) {
    const pool = (ids ? ids.map((id) => this._layers.get(id)).filter(Boolean) : this.list()).filter((l) => !l.loaded);
    const result = { loaded: [], failed: [], skipped: [] };
    const total = pool.length;
    if (total === 0) {
      this._progress(100, 'layers ready', onProgress);
      return result;
    }
    const pct = new Array(total).fill(0);
    const report = (label) => this._progress(pct.reduce((a, b) => a + b, 0) / total, label, onProgress);
    report('loading layers');
    const data = this.ctx && this.ctx.data;

    await runPool(pool, concurrency, async (layer, k) => {
      const missing = data && typeof data.isAvailable === 'function' && data.ready !== false
        ? layer.requires.filter((d) => !data.isAvailable(d))
        : [];
      if (missing.length) {
        layer.error = new Error(`missing dataset(s): ${missing.join(', ')}`);
        result.skipped.push({ id: layer.id, missing });
        log.warn('LayerManager', `layer "${layer.id}" skipped, missing dataset(s): ${missing.join(', ')}`);
        this._emit('toast', { level: 'warn', message: `${layer.label}: data not available (${missing.join(', ')})` });
        pct[k] = 100;
        report(`${layer.label} skipped`);
        return;
      }
      try {
        await layer.loadOnce((p, label) => {
          pct[k] = Math.max(pct[k], Math.min(100, p || 0));
          report(label || layer.label);
        });
        result.loaded.push(layer.id);
        this._emit('layer:loaded', { id: layer.id });
      } catch (error) {
        result.failed.push({ id: layer.id, error });
        log.error('LayerManager', `layer "${layer.id}" failed to load:`, error);
        this._emit('error', { source: `layer:${layer.id}`, error });
        this._emit('toast', { level: 'error', message: `Layer "${layer.label}" failed to load: ${error && error.message ? error.message : error}` });
      }
      pct[k] = 100;
      report(`${layer.label} ready`);
    }, { settle: true });
    this._progress(100, 'layers ready', onProgress);
    return result;
  }

  /**
   * Load a single layer now (idempotent).
   * @param {string} id
   * @param {(pct:number,label?:string)=>void} [onProgress]
   * @returns {Promise<void>}
   */
  loadLayer(id, onProgress) {
    const l = this._layers.get(id);
    if (!l) return Promise.reject(new Error(`LayerManager.loadLayer: unknown layer "${id}"`));
    return l.loadOnce(onProgress);
  }

  /**
   * Deliver a TwinState update to every visible AND loaded layer (hidden/unloaded layers are skipped; they
   * get a full replay when shown).
   * @param {object} state TwinState
   * @param {Object<string,boolean>} changed ChangedFlags
   */
  dispatchState(state, changed) {
    this.lastState = state;
    for (const l of this.list()) {
      if (!l.visible || !l.loaded) continue;
      l._guard('onState', () => l.onState(state, changed));
    }
  }

  /**
   * Deliver a clock tick to visible+loaded layers that implement `onTime`.
   * @param {number} tSec
   */
  dispatchTime(tSec) {
    for (const l of this._layers.values()) {
      if (!l.visible || !l.loaded || typeof l.onTime !== 'function') continue;
      l._guard('onTime', () => l.onTime(tSec));
    }
  }

  /** Dispose every layer and clear the registry. */
  dispose() {
    for (const id of [...this._layers.keys()]) this.unregister(id);
    this.lastState = null;
  }

  /**
   * @private
   * @param {number} pct
   * @param {string} label
   * @param {Function} [cb]
   */
  _progress(pct, label, cb) {
    this._emit('boot:progress', { stage: 'layers', label: label || '', pct });
    if (cb) cb(pct, label);
  }
}
