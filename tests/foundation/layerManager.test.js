import { describe, it, expect, beforeAll } from 'vitest';
import { TwinLayer } from '../../src/render/TwinLayer.js';
import { LayerManager, LAYER_GROUPS, LAYER_STORAGE_KEY } from '../../src/render/LayerManager.js';
import { EventBus } from '../../src/core/EventBus.js';
import { CHANGED_ALL, CHANGED_NONE, newChanged } from '../../src/core/TwinState.js';
import { sleep } from '../../src/core/async.js';
import { setLogLevel } from '../../src/core/log.js';

beforeAll(() => setLogLevel('silent'));

/** in-memory Storage stand-in */
function memStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    raw: m,
  };
}

/** a configurable fake layer that records everything done to it */
class FakeLayer extends TwinLayer {
  constructor(ctx, opts = {}) {
    super(ctx, { id: opts.id || 'roads', ...opts });
    this.loadMs = opts.loadMs || 0;
    this.failLoad = !!opts.failLoad;
    this.calls = [];
    this.primitivesShown = null;
    this.loadCount = 0;
  }

  async load(onProgress) {
    this.loadCount++;
    this.calls.push('load');
    onProgress(10, `${this.id} start`);
    if (this.loadMs) await sleep(this.loadMs);
    if (this.failLoad) throw new Error(`${this.id} exploded`);
    this.primitivesShown = false;
    onProgress(100, `${this.id} done`);
  }

  applyVisibility(v) {
    this.calls.push(`vis:${v}`);
    this.primitivesShown = v;
  }

  onState(state, changed) {
    this.calls.push(['state', state, { ...changed }]);
  }
}

function makeCtx(config = {}) {
  const bus = new EventBus();
  const events = [];
  bus.onAny((p, evt) => events.push([evt, p]));
  return { bus, events, config, requestRender() { this.renders = (this.renders || 0) + 1; } };
}

const evts = (ctx, name) => ctx.events.filter((e) => e[0] === name).map((e) => e[1]);

describe('TwinLayer', () => {
  it('requires an id and falls back to LAYER_META for missing options', () => {
    const ctx = makeCtx();
    expect(() => new TwinLayer(ctx, {})).toThrow(/id/);
    const l = new TwinLayer(ctx, { id: 'hospitals' });
    expect(l.label).toBe('Hospitals');
    expect(l.group).toBe('FACILITIES');
    expect(l.classification).toBe('REAL');
    expect(l.defaultVisible).toBe(true);
    expect(l.visible).toBe(true);
    expect(l.loaded).toBe(false);
    expect(l.loading).toBe(false);
    const custom = new TwinLayer(ctx, {
      id: 'x', label: 'X', group: 'G', classification: 'SIMULATED', defaultVisible: false, order: 5, requires: ['roads'], legend: [{ color: '#fff', label: 'a' }],
    });
    expect(custom).toMatchObject({ id: 'x', label: 'X', group: 'G', classification: 'SIMULATED', defaultVisible: false, visible: false, order: 5, requires: ['roads'] });
    expect(custom.legend).toEqual([{ color: '#fff', label: 'a' }]);
    expect(custom.describe()).toMatchObject({ id: 'x', visible: false, loaded: false, error: null });
  });

  it('loadOnce runs load() once, shares the promise, sets flags and is idempotent', async () => {
    const ctx = makeCtx();
    const l = new FakeLayer(ctx, { loadMs: 10 });
    const p1 = l.loadOnce();
    const p2 = l.loadOnce();
    expect(l.loading).toBe(true);
    expect(l.loaded).toBe(false);
    await Promise.all([p1, p2]);
    expect(l.loadCount).toBe(1);
    expect(l.loaded).toBe(true);
    expect(l.loading).toBe(false);
    await l.loadOnce();
    expect(l.loadCount).toBe(1);
  });

  it('a failed load records the error, rejects, and can be retried', async () => {
    const ctx = makeCtx();
    const l = new FakeLayer(ctx, { failLoad: true });
    await expect(l.loadOnce()).rejects.toThrow('roads exploded');
    expect(l.loaded).toBe(false);
    expect(l.loading).toBe(false);
    expect(l.error.message).toBe('roads exploded');
    expect(l.describe().error).toBe('roads exploded');
    l.failLoad = false;
    await l.loadOnce();
    expect(l.loaded).toBe(true);
    expect(l.error).toBeNull();
  });

  it('queues show/hide requested before load and applies the final wish exactly once after load', async () => {
    const ctx = makeCtx();
    const l = new FakeLayer(ctx, { id: 'roads', defaultVisible: false, loadMs: 15 });
    expect(l.visible).toBe(false);
    const p = l.loadOnce();
    l.show();
    l.hide();
    l.setVisible(true);
    expect(l.calls.filter((c) => typeof c === 'string' && c.startsWith('vis'))).toEqual([]); // nothing applied yet
    expect(l.visible).toBe(true);
    await p;
    expect(l.calls.filter((c) => typeof c === 'string' && c.startsWith('vis'))).toEqual(['vis:true']);
    expect(l.primitivesShown).toBe(true);
  });

  it('a layer that stays hidden gets applyVisibility(false) once after load and no state', async () => {
    const ctx = makeCtx();
    ctx.twin = { state: { version: 1 } };
    const l = new FakeLayer(ctx, { defaultVisible: false });
    await l.loadOnce();
    expect(l.calls).toEqual(['load', 'vis:false']);
  });

  it('replays the latest state with CHANGED_ALL when shown, and once after load while visible', async () => {
    const ctx = makeCtx();
    const state = { version: 9 };
    ctx.twin = { state };
    const l = new FakeLayer(ctx, { defaultVisible: true });
    await l.loadOnce();
    const states = () => l.calls.filter((c) => Array.isArray(c));
    expect(states()).toHaveLength(1);
    expect(states()[0][1]).toBe(state);
    expect(states()[0][2]).toEqual({ ...CHANGED_ALL });
    l.hide();
    l.show();
    expect(states()).toHaveLength(2);
    l.show(); // no change: no replay
    expect(states()).toHaveLength(2);
    expect(ctx.renders).toBeGreaterThan(0);
  });

  it('hook exceptions are contained and reported on the bus', async () => {
    const ctx = makeCtx();
    ctx.twin = { state: {} };
    class Bad extends FakeLayer {
      onState() {
        throw new Error('bad state hook');
      }
    }
    const l = new Bad(ctx, { id: 'hospitals' });
    await expect(l.loadOnce()).resolves.toBeUndefined();
    expect(evts(ctx, 'error').some((e) => e.source === 'layer:hospitals' && /bad state hook/.test(e.error.message))).toBe(true);
  });

  it('subclasses that override show()/hide() instead of applyVisibility are driven after load too', async () => {
    const ctx = makeCtx();
    class Legacy extends TwinLayer {
      constructor(c) {
        super(c, { id: 'terrain', defaultVisible: true });
        this.shows = [];
      }

      async load() {
        this.prim = { show: false };
      }

      show() {
        super.show();
        if (this.loaded) {
          this.prim.show = true;
          this.shows.push(true);
        }
      }

      hide() {
        super.hide();
        if (this.loaded) {
          this.prim.show = false;
          this.shows.push(false);
        }
      }
    }
    const l = new Legacy(ctx);
    l.hide(); // before load: must not touch this.prim (undefined) -> queued
    l.setVisible(true);
    await l.loadOnce();
    expect(l.prim.show).toBe(true);
    l.setVisible(false);
    expect(l.prim.show).toBe(false);
  });

  it('track() cleanups run on dispose and a disposed layer no longer loads', async () => {
    const ctx = makeCtx();
    const l = new FakeLayer(ctx);
    let cleaned = 0;
    l.track(() => cleaned++);
    l.track(() => {
      throw new Error('cleanup failure ignored');
    });
    l.track(() => cleaned++);
    l.dispose();
    expect(cleaned).toBe(2);
    expect(l.disposed).toBe(true);
    await l.loadOnce();
    expect(l.loaded).toBe(false);
  });
});

describe('LayerManager', () => {
  it('registers layers, rejects duplicates, lists in order and groups in LAYER_GROUPS order', () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    ctx.layers = lm;
    lm.register(new FakeLayer(ctx, { id: 'hospitals' }));
    lm.register(new FakeLayer(ctx, { id: 'roads' }));
    lm.register(new FakeLayer(ctx, { id: 'buildings' }));
    lm.register(new FakeLayer(ctx, { id: 'floodRisk' }));
    lm.register(new FakeLayer(ctx, { id: 'custom1', group: 'MY GROUP', order: 5000 }));
    expect(() => lm.register(new FakeLayer(ctx, { id: 'roads' }))).toThrow(/duplicate/);
    expect(() => lm.register({})).toThrow();
    expect(lm.list().map((l) => l.id)).toEqual(['roads', 'buildings', 'hospitals', 'floodRisk', 'custom1']);
    expect(lm.get('roads')).toBeInstanceOf(FakeLayer);
    expect(lm.get('nope')).toBeUndefined();
    expect(lm.has('roads')).toBe(true);
    const groups = lm.listByGroup();
    expect(groups.map((g) => g.id)).toEqual(['BASE GEOGRAPHY', 'FACILITIES', 'RISK', 'MY GROUP']);
    expect(groups[0].layers.map((l) => l.id)).toEqual(['roads', 'buildings']);
    expect(LAYER_GROUPS.map((g) => g.id)).toEqual(['BASE GEOGRAPHY', 'FACILITIES', 'POPULATION & TRAFFIC', 'RISK', 'DISASTER', 'EVACUATION']);
    expect(lm.visibility()).toEqual({ roads: true, buildings: true, hospitals: true, floodRisk: true, custom1: true });
  });

  it('setVisible/toggle update the layer, emit layer:visibility once per real change and persist', async () => {
    const ctx = makeCtx();
    const storage = memStorage();
    const lm = new LayerManager(ctx, { storage });
    const roads = lm.register(new FakeLayer(ctx, { id: 'roads' }));
    await roads.loadOnce();
    expect(lm.setVisible('roads', false)).toBe(true);
    expect(roads.visible).toBe(false);
    expect(roads.primitivesShown).toBe(false);
    lm.setVisible('roads', false); // unchanged
    expect(lm.toggle('roads')).toBe(true);
    expect(lm.isVisible('roads')).toBe(true);
    expect(lm.setVisible('ghost', true)).toBe(false);
    expect(lm.toggle('ghost')).toBe(false);
    expect(evts(ctx, 'layer:visibility')).toEqual([{ id: 'roads', visible: false }, { id: 'roads', visible: true }]);
    expect(JSON.parse(storage.getItem(LAYER_STORAGE_KEY))).toEqual({ roads: true });
    lm.setVisible('roads', false);
    expect(JSON.parse(storage.getItem(LAYER_STORAGE_KEY))).toEqual({ roads: false });
  });

  it('direct layer.show()/hide() also emit and persist exactly once', async () => {
    const ctx = makeCtx();
    const storage = memStorage();
    const lm = new LayerManager(ctx, { storage });
    const l = lm.register(new FakeLayer(ctx, { id: 'roads' }));
    await l.loadOnce();
    l.hide();
    l.hide();
    expect(evts(ctx, 'layer:visibility')).toEqual([{ id: 'roads', visible: false }]);
    expect(JSON.parse(storage.getItem(LAYER_STORAGE_KEY)).roads).toBe(false);
  });

  it('restores persisted visibility on register (and survives broken storage)', () => {
    const storage = memStorage({ [LAYER_STORAGE_KEY]: JSON.stringify({ roads: false, hospitals: true, junk: 'x' }) });
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage });
    expect(lm.register(new FakeLayer(ctx, { id: 'roads' })).visible).toBe(false);
    expect(lm.register(new FakeLayer(ctx, { id: 'hospitals', defaultVisible: false })).visible).toBe(true);
    expect(lm.register(new FakeLayer(ctx, { id: 'buildings', defaultVisible: false })).visible).toBe(false);
    for (const bad of ['not json', '[1,2]', 'null', '42']) {
      const lm2 = new LayerManager(makeCtx(), { storage: memStorage({ [LAYER_STORAGE_KEY]: bad }) });
      expect(lm2.register(new FakeLayer(makeCtx(), { id: 'roads' })).visible).toBe(true);
    }
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    const lm3 = new LayerManager(makeCtx(), { storage: throwing });
    const l3 = lm3.register(new FakeLayer(makeCtx(), { id: 'roads' }));
    expect(() => lm3.setVisible('roads', false)).not.toThrow();
    expect(l3.visible).toBe(false);
    const lm4 = new LayerManager(makeCtx(), { storage: memStorage(), persist: false });
    lm4.register(new FakeLayer(makeCtx(), { id: 'roads' }));
    lm4.setVisible('roads', false);
    expect(lm4._storage.getItem(LAYER_STORAGE_KEY)).toBeNull();
  });

  it('works with no localStorage at all (Node) and with the default storage lookup guarded', () => {
    expect(typeof localStorage).toBe('undefined');
    const ctx = makeCtx();
    const lm = new LayerManager(ctx);
    const l = lm.register(new FakeLayer(ctx, { id: 'roads' }));
    lm.toggle('roads');
    expect(l.visible).toBe(false);
  });

  it('URL overrides (?layers= exact set, ?hide=) win over storage and are not persisted', () => {
    const storage = memStorage({ [LAYER_STORAGE_KEY]: JSON.stringify({ roads: true, buildings: true }) });
    const ctx = makeCtx({ layers: ['roads', 'hospitals'], hide: ['hospitals'] });
    const lm = new LayerManager(ctx, { storage });
    expect(lm.register(new FakeLayer(ctx, { id: 'roads' })).visible).toBe(true);
    expect(lm.register(new FakeLayer(ctx, { id: 'buildings' })).visible).toBe(false);
    expect(lm.register(new FakeLayer(ctx, { id: 'hospitals' })).visible).toBe(false);
    expect(JSON.parse(storage.getItem(LAYER_STORAGE_KEY))).toEqual({ roads: true, buildings: true });
  });

  it('show-before-load is queued: layer:visibility fires immediately, geometry only toggled after load', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: memStorage() });
    const l = lm.register(new FakeLayer(ctx, { id: 'roads', defaultVisible: false, loadMs: 20 }));
    const loading = lm.loadAll();
    lm.setVisible('roads', true);
    expect(evts(ctx, 'layer:visibility')).toEqual([{ id: 'roads', visible: true }]);
    expect(l.primitivesShown).toBeNull();
    await loading;
    expect(l.primitivesShown).toBe(true);
    expect(l.calls.filter((c) => c === 'vis:true')).toHaveLength(1);
  });

  it('dispatchState reaches only visible + loaded layers and remembers lastState', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    ctx.layers = lm;
    const a = lm.register(new FakeLayer(ctx, { id: 'roads' }));
    const b = lm.register(new FakeLayer(ctx, { id: 'buildings', defaultVisible: false }));
    const c = lm.register(new FakeLayer(ctx, { id: 'hospitals' })); // visible but never loaded
    await a.loadOnce();
    await b.loadOnce();
    const state = { version: 3 };
    const flags = newChanged({ roads: true });
    lm.dispatchState(state, flags);
    const states = (l) => l.calls.filter((x) => Array.isArray(x));
    expect(states(a)).toHaveLength(1);
    expect(states(a)[0][1]).toBe(state);
    expect(states(a)[0][2]).toEqual(flags);
    expect(states(b)).toHaveLength(0); // hidden
    expect(states(c)).toHaveLength(0); // not loaded
    expect(lm.lastState).toBe(state);
    // becoming visible replays the last state with ALL flags
    lm.setVisible('buildings', true);
    expect(states(b)).toHaveLength(1);
    expect(states(b)[0][1]).toBe(state);
    expect(states(b)[0][2]).toEqual({ ...CHANGED_ALL });
    // finishing its load while visible replays too
    await c.loadOnce();
    expect(states(c)).toHaveLength(1);
    expect(states(c)[0][2]).toEqual({ ...CHANGED_ALL });
    expect(CHANGED_NONE.roads).toBe(false);
  });

  it('dispatchState isolates throwing layers', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    class Bad extends FakeLayer {
      onState() {
        throw new Error('nope');
      }
    }
    const bad = lm.register(new Bad(ctx, { id: 'roads' }));
    const good = lm.register(new FakeLayer(ctx, { id: 'buildings' }));
    await bad.loadOnce();
    await good.loadOnce();
    expect(() => lm.dispatchState({}, newChanged(true))).not.toThrow();
    expect(good.calls.filter((x) => Array.isArray(x)).length).toBeGreaterThanOrEqual(1);
    expect(evts(ctx, 'error').some((e) => e.source === 'layer:roads')).toBe(true);
  });

  it('dispatchTime calls onTime only on visible+loaded layers that define it', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    const times = [];
    class Timed extends FakeLayer {
      onTime(t) {
        times.push([this.id, t]);
      }
    }
    const t1 = lm.register(new Timed(ctx, { id: 'cyclonePath' }));
    const t2 = lm.register(new Timed(ctx, { id: 'damageZones', defaultVisible: false }));
    lm.register(new FakeLayer(ctx, { id: 'roads' }));
    await lm.loadAll();
    lm.dispatchTime(12.5);
    expect(times).toEqual([['cyclonePath', 12.5]]);
    expect(t1.loaded && t2.loaded).toBe(true);
  });

  it('loadAll respects the concurrency limit and loads in order', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    let active = 0;
    let peak = 0;
    const order = [];
    class Slow extends FakeLayer {
      async load(p) {
        active++;
        peak = Math.max(peak, active);
        order.push(this.id);
        await sleep(15);
        p(100);
        active--;
        this.loadCount++;
      }
    }
    for (const id of ['coastline', 'waterBodies', 'terrain', 'roads', 'buildings', 'hospitals', 'shelters']) lm.register(new Slow(ctx, { id }));
    const res = await lm.loadAll({ concurrency: 3 });
    expect(peak).toBe(3);
    expect(order).toEqual(['coastline', 'waterBodies', 'terrain', 'roads', 'buildings', 'hospitals', 'shelters']);
    expect(res.loaded).toHaveLength(7);
    expect(res.failed).toEqual([]);
    expect(res.skipped).toEqual([]);
    expect(lm.list().every((l) => l.loaded)).toBe(true);
    const again = await lm.loadAll();
    expect(again.loaded).toEqual([]); // nothing left to load
  });

  it('loadAll emits monotonic boot:progress (0..100) and layer:loaded, and calls onProgress', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    for (const id of ['roads', 'buildings', 'hospitals']) lm.register(new FakeLayer(ctx, { id, loadMs: 5 }));
    const seen = [];
    await lm.loadAll({ concurrency: 2, onProgress: (pct, label) => seen.push([pct, label]) });
    const prog = evts(ctx, 'boot:progress').filter((e) => e.stage === 'layers');
    expect(prog.length).toBeGreaterThan(3);
    for (let i = 1; i < prog.length; i++) expect(prog[i].pct).toBeGreaterThanOrEqual(prog[i - 1].pct - 1e-9);
    expect(prog[prog.length - 1].pct).toBe(100);
    expect(prog[0].pct).toBeLessThan(100);
    expect(seen[seen.length - 1][0]).toBe(100);
    expect(evts(ctx, 'layer:loaded').map((e) => e.id).sort()).toEqual(['buildings', 'hospitals', 'roads']);
  });

  it('a failing layer is reported without stopping the others', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    lm.register(new FakeLayer(ctx, { id: 'roads' }));
    lm.register(new FakeLayer(ctx, { id: 'buildings', failLoad: true }));
    lm.register(new FakeLayer(ctx, { id: 'hospitals' }));
    const res = await lm.loadAll({ concurrency: 1 });
    expect(res.loaded.sort()).toEqual(['hospitals', 'roads']);
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].id).toBe('buildings');
    expect(evts(ctx, 'error').some((e) => e.source === 'layer:buildings')).toBe(true);
    expect(evts(ctx, 'toast').some((t) => t.level === 'error' && /Buildings/.test(t.message))).toBe(true);
    expect(lm.get('buildings').loaded).toBe(false);
    expect(evts(ctx, 'boot:progress').at(-1).pct).toBe(100);
  });

  it('skips layers whose required dataset is unavailable (warn toast) and loads the rest', async () => {
    const ctx = makeCtx();
    ctx.data = { ready: true, isAvailable: (id) => id !== 'waterBodies' };
    const lm = new LayerManager(ctx, { storage: null });
    const wb = lm.register(new FakeLayer(ctx, { id: 'waterBodies', requires: ['waterBodies'] }));
    const r = lm.register(new FakeLayer(ctx, { id: 'roads', requires: ['roads'] }));
    const res = await lm.loadAll();
    expect(res.skipped).toEqual([{ id: 'waterBodies', missing: ['waterBodies'] }]);
    expect(res.loaded).toEqual(['roads']);
    expect(wb.loaded).toBe(false);
    expect(wb.loadCount).toBe(0);
    expect(wb.error.message).toMatch(/missing dataset/);
    expect(r.loaded).toBe(true);
    expect(evts(ctx, 'toast').some((t) => t.level === 'warn' && /Water Bodies/.test(t.message))).toBe(true);
  });

  it('loadAll({ids}) loads only the named layers; loadLayer loads one; unknown ids reject', async () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    const a = lm.register(new FakeLayer(ctx, { id: 'roads' }));
    const b = lm.register(new FakeLayer(ctx, { id: 'buildings' }));
    await lm.loadAll({ ids: ['roads'] });
    expect(a.loaded).toBe(true);
    expect(b.loaded).toBe(false);
    await lm.loadLayer('buildings');
    expect(b.loaded).toBe(true);
    await expect(lm.loadLayer('ghost')).rejects.toThrow(/unknown layer/);
    const empty = new LayerManager(makeCtx(), { storage: null });
    expect(await empty.loadAll()).toEqual({ loaded: [], failed: [], skipped: [] });
  });

  it('setMode calls layer.setMode and emits layer:mode', () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    const modes = [];
    class Moded extends FakeLayer {
      setMode(m) {
        modes.push(m);
      }
    }
    lm.register(new Moded(ctx, { id: 'riskHeatmap' }));
    expect(lm.setMode('riskHeatmap', 'flood')).toBe(true);
    expect(modes).toEqual(['flood']);
    expect(evts(ctx, 'layer:mode')).toEqual([{ id: 'riskHeatmap', mode: 'flood' }]);
    expect(lm.setMode('ghost', 'x')).toBe(false);
  });

  it('unregister/dispose release layers', () => {
    const ctx = makeCtx();
    const lm = new LayerManager(ctx, { storage: null });
    const a = lm.register(new FakeLayer(ctx, { id: 'roads' }));
    lm.register(new FakeLayer(ctx, { id: 'buildings' }));
    expect(lm.unregister('roads')).toBe(true);
    expect(lm.unregister('roads')).toBe(false);
    expect(a.disposed).toBe(true);
    lm.dispose();
    expect(lm.list()).toEqual([]);
    expect(lm.lastState).toBeNull();
  });
});
