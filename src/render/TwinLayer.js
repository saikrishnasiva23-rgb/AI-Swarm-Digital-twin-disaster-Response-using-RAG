/**
 * TwinLayer (FOUNDATION) - base class of every render layer, ARCHITECTURE section 12.1.
 *
 * This file is DOM/Cesium free (it only keeps the contract); concrete layers in `src/render/layers/**`
 * import Cesium themselves. Do not add Cesium imports here.
 *
 * LIFECYCLE a subclass author must know
 * -------------------------------------
 *   const layer = new MyLayer(ctx, { id:'hospitals', ... });   // constructor: cheap, no geometry
 *   ctx.layers.register(layer);                                // visibility restored from localStorage
 *   await ctx.layers.loadAll({concurrency});                   // -> layer.loadOnce() -> YOUR load()
 *
 *  1. Override `async load(onProgress)`: build primitives/entities/datasources. Call `onProgress(pct, label)`
 *     with pct 0..100 as you go. Create everything HIDDEN-capable (toggle `.show`, never rebuild). You do NOT
 *     need to set `this.loaded`; `loadOnce()` does after your promise resolves. Do not call `show()` yourself.
 *  2. Visibility: the user may toggle a layer BEFORE it finished loading. `setVisible()` then only records the
 *     wish (`this.visible`, "queued"); once `load()` resolves the base class applies it by calling
 *     `this.show()` or `this.hide()` exactly once with `loaded === true`. Therefore:
 *       - EITHER override `applyVisibility(visible)` (recommended: toggle `.show` of your primitives; it is
 *         only ever called when loaded, on every real change and once after load), OR
 *       - override `show()`/`hide()`: call `super.show()` / `super.hide()` first and guard on `this.loaded`.
 *     `show()/hide()/setVisible()` must NOT rebuild geometry.
 *  3. `onState(state, changed)` receives TwinState updates ONLY while `visible && loaded`; when the layer is
 *     (re)shown or finishes loading while visible it is called once with `CHANGED_ALL` and the latest state.
 *     State is mutated in place: read `state.*` fresh each call, never cache the typed arrays.
 *  4. Optional hooks: `onTime(tSec)` (cheap per-tick hints), `pick(ref)`/`describePick(ref)`, `setMode(mode)`.
 *  5. Use `this.track(unsubscribeFn)` for bus subscriptions so `dispose()` releases them. Override
 *     `dispose()`, release your primitives, then `super.dispose()`.
 *  6. Pickable primitives/entities must use PickRef ids (see `src/core/pickRef.js`).
 *
 * Constructor options (missing ones fall back to `config/layers.js` LAYER_META for the id):
 *   id (required), label, group, classification ('REAL'|'ESTIMATED'|'SIMULATED'|'CONFIGURED'), defaultVisible,
 *   order, requires:[datasetIds] (LayerManager skips the layer with a warning if one is unavailable),
 *   legend:[{color,label}].
 *
 * Errors thrown by your hooks while the manager drives them are caught, logged and reported on the bus
 * (`error {source:'layer:<id>'}`); they never break other layers.
 */
import { LAYER_META } from '../config/layers.js';
import { CHANGED_ALL } from '../core/TwinState.js';
import { log } from '../core/log.js';

const noop = () => {};

/** Base class of every render layer (lifecycle and hooks are documented in the file header). */
export class TwinLayer {
  /**
   * @param {object} ctx the application context (needs nothing at construction time)
   * @param {{id:string, label?:string, group?:string, classification?:string, defaultVisible?:boolean,
   *   order?:number, requires?:string[], legend?:Array<{color:string,label:string}>}} opts
   */
  constructor(ctx, opts = {}) {
    if (!opts.id || typeof opts.id !== 'string') throw new Error('TwinLayer: options.id (string) is required');
    const meta = LAYER_META[opts.id] || {};
    /** shared application context */
    this.ctx = ctx;
    /** layer id (exact strings of ARCHITECTURE section 7) */
    this.id = opts.id;
    /** display name */
    this.label = opts.label !== undefined ? opts.label : meta.label || opts.id;
    /** group id/label in the layer panel */
    this.group = opts.group !== undefined ? opts.group : meta.group || 'OTHER';
    /** dominant provenance class of what the layer draws */
    this.classification = opts.classification !== undefined ? opts.classification : meta.classification || 'REAL';
    /** initial visibility when nothing is persisted */
    this.defaultVisible = opts.defaultVisible !== undefined ? !!opts.defaultVisible
      : meta.defaultVisible !== undefined ? meta.defaultVisible : true;
    /** sort key (group order * 100 + position inside the group by default) */
    this.order = opts.order !== undefined ? opts.order : meta.order !== undefined ? meta.order : 1000;
    /** dataset ids this layer needs */
    this.requires = opts.requires ? [...opts.requires] : [];
    /** legend entries */
    this.legend = opts.legend ? opts.legend.map((l) => ({ ...l })) : [];
    /** intended visibility (may be set before the layer is loaded: queued) */
    this.visible = this.defaultVisible;
    /** true once `load()` resolved */
    this.loaded = false;
    /** true while `load()` is running */
    this.loading = false;
    /** set by dispose() */
    this.disposed = false;
    /** last load error (null when none) */
    this.error = null;
    /** @private */ this._loadPromise = null;
    /** @private */ this._disposers = [];
    /** @private */ this._force = false;
    /** @private set by LayerManager.register */ this._manager = null;
  }

  /** @returns {boolean} loaded and visible: the layer is actually on screen / receiving state */
  get active() {
    return this.loaded && this.visible;
  }

  /**
   * Build the layer's geometry. OVERRIDE in subclasses (the base implementation does nothing, which is a
   * valid "no geometry, state-only" layer). Must be idempotent. Report progress as `onProgress(pct, label)`.
   * @param {(pct:number, label?:string)=>void} [onProgress]
   * @returns {Promise<void>}
   */
  async load(onProgress) { // eslint-disable-line no-unused-vars
    /* no geometry by default */
  }

  /**
   * Run `load()` at most once; concurrent callers share the same promise. Sets `loading`/`loaded`/`error`,
   * then applies any visibility requested while loading and replays state if visible. Rejects when `load()`
   * throws (a later call retries).
   * @param {(pct:number, label?:string)=>void} [onProgress]
   * @returns {Promise<void>}
   */
  loadOnce(onProgress) {
    if (this.disposed || this.loaded) return Promise.resolve();
    if (this._loadPromise) return this._loadPromise;
    this.loading = true;
    this.error = null;
    const p = (async () => {
      try {
        await this.load(onProgress || noop);
      } catch (e) {
        this.loading = false;
        this.error = e;
        this._loadPromise = null;
        throw e;
      }
      this.loading = false;
      if (this.disposed) return;
      this.loaded = true;
      this._finishLoad();
    })();
    this._loadPromise = p;
    return p;
  }

  /** Make the layer visible (queued if not loaded). Does not rebuild geometry. */
  show() {
    this._set(true);
  }

  /** Hide the layer (queued if not loaded). Does not rebuild geometry. */
  hide() {
    this._set(false);
  }

  /**
   * Show/hide. Before the layer is loaded this only records the wish (queued); afterwards it calls
   * `show()`/`hide()` so subclass overrides run.
   * @param {boolean} v
   */
  setVisible(v) {
    const want = !!v;
    if (!this.loaded) {
      const changed = this.visible !== want;
      this.visible = want;
      if (changed) this._notifyVisibility();
      return;
    }
    if (want) this.show();
    else this.hide();
  }

  /**
   * Hook: toggle your primitives' `.show` / datasources here. Called only when `loaded`, on every real
   * visibility change and once after `load()` completes. Default does nothing.
   * @param {boolean} visible
   */
  applyVisibility(visible) { // eslint-disable-line no-unused-vars
    /* subclasses toggle primitive.show */
  }

  /**
   * Receive a TwinState update (only while `visible && loaded`; once with CHANGED_ALL when shown).
   * @param {object} state TwinState (mutated in place)
   * @param {Object<string,boolean>} changed ChangedFlags
   */
  onState(state, changed) { // eslint-disable-line no-unused-vars
    /* subclasses override */
  }

  /**
   * Ask the render loop for a frame (no-op in headless contexts).
   */
  requestRender() {
    const c = this.ctx;
    if (c && typeof c.requestRender === 'function') c.requestRender();
  }

  /**
   * Register an unsubscribe/cleanup function that `dispose()` will call.
   * @param {() => void} fn
   * @returns {() => void} the same function
   */
  track(fn) {
    if (typeof fn === 'function') this._disposers.push(fn);
    return fn;
  }

  /**
   * Plain description for the UI (layer panel, legend, API `getMapState`).
   * @returns {{id:string,label:string,group:string,classification:string,defaultVisible:boolean,order:number,
   *   requires:string[],legend:Array<{color:string,label:string}>,visible:boolean,loaded:boolean,loading:boolean,error:string|null}}
   */
  describe() {
    return {
      id: this.id,
      label: this.label,
      group: this.group,
      classification: this.classification,
      defaultVisible: this.defaultVisible,
      order: this.order,
      requires: [...this.requires],
      legend: this.legend.map((l) => ({ ...l })),
      visible: this.visible,
      loaded: this.loaded,
      loading: this.loading,
      error: this.error ? String(this.error.message || this.error) : null,
    };
  }

  /**
   * Release resources. Subclasses release their primitives first, then call `super.dispose()`.
   */
  dispose() {
    this.disposed = true;
    this.loaded = false;
    this.loading = false;
    for (const fn of this._disposers.splice(0)) {
      try {
        fn();
      } catch (e) {
        log.warn(`layer:${this.id}`, 'dispose callback threw:', e);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // internals

  /** @private */
  _set(v) {
    const changed = this.visible !== v;
    this.visible = v;
    // not loaded: queued, _finishLoad() applies it later
    if (this.loaded && (changed || this._force)) {
      this._guard('applyVisibility', () => this.applyVisibility(v));
      if (v) this._replayState();
      this.requestRender();
    }
    if (changed) this._notifyVisibility(); // after the primitives are updated
  }

  /** @private called by loadOnce after a successful load */
  _finishLoad() {
    this._force = true;
    try {
      if (this.visible) this.show();
      else this.hide();
    } finally {
      this._force = false;
    }
  }

  /** @private tell the manager (persistence + `layer:visibility` event) */
  _notifyVisibility() {
    const m = this._manager;
    if (m && typeof m.layerVisibilityChanged === 'function') m.layerVisibilityChanged(this);
  }

  /** @private dispatch the latest state with all flags set */
  _replayState() {
    const st = (this._manager && this._manager.lastState) || (this.ctx && this.ctx.twin && this.ctx.twin.state) || null;
    if (!st) return;
    this._guard('onState', () => this.onState(st, CHANGED_ALL));
  }

  /**
   * Run a hook, containing errors.
   * @private
   * @param {string} what
   * @param {() => void} fn
   */
  _guard(what, fn) {
    try {
      fn();
    } catch (error) {
      log.error(`layer:${this.id}`, `${what} threw:`, error);
      const bus = this.ctx && this.ctx.bus;
      if (bus) bus.emit('error', { source: `layer:${this.id}`, error });
    }
  }
}
