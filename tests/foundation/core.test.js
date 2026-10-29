import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { EventBus } from '../../src/core/EventBus.js';
import { SimClock, formatSimTime, DEFAULT_SCENARIO_TIMING, SPEED_STEPS } from '../../src/core/SimClock.js';
import { hash32, hashUnit, hashRange, mulberry32, createRng } from '../../src/core/rng.js';
import {
  yieldFrame, sleep, createProgress, createYielder, runPool, clampPct,
} from '../../src/core/async.js';
import {
  log, createLogger, setLogLevel, getLogLevel, setLogConsole, getLogBuffer, clearLogBuffer, onLog,
} from '../../src/core/log.js';
import { makePickRef, isPickRef, samePickRef, pickRefKey } from '../../src/core/pickRef.js';

beforeAll(() => {
  setLogLevel('silent');
});
afterAll(() => {
  setLogLevel('warn');
});

describe('EventBus', () => {
  it('on/emit/off/once and unsubscribe functions', () => {
    const bus = new EventBus();
    const got = [];
    const off = bus.on('a', (p, evt) => got.push(['on', p, evt]));
    bus.once('a', (p) => got.push(['once', p]));
    expect(bus.listenerCount('a')).toBe(2);
    expect(bus.emit('a', 1)).toBe(2);
    bus.emit('a', 2);
    expect(got).toEqual([['on', 1, 'a'], ['once', 1], ['on', 2, 'a']]);
    off();
    bus.emit('a', 3);
    expect(got).toHaveLength(3);
    const cb = () => got.push('x');
    bus.on('b', cb);
    bus.on('b', cb);
    bus.off('b', cb);
    bus.emit('b');
    expect(got).toHaveLength(3);
    bus.on('c', cb);
    bus.off('c');
    expect(bus.listenerCount('c')).toBe(0);
    expect(bus.emit('never-subscribed')).toBe(0);
  });

  it('a throwing listener never breaks other listeners or the emitter, and is reported on "error"', () => {
    const bus = new EventBus();
    const order = [];
    const errors = [];
    bus.on('error', (e) => errors.push(e));
    bus.on('evt', () => order.push(1));
    bus.on('evt', () => {
      throw new Error('boom');
    });
    bus.on('evt', () => order.push(3));
    expect(() => bus.emit('evt', 'p')).not.toThrow();
    expect(order).toEqual([1, 3]);
    expect(errors).toHaveLength(1);
    expect(errors[0].source).toBe('EventBus:evt');
    expect(errors[0].error.message).toBe('boom');
  });

  it('a throwing "error" listener does not recurse forever', () => {
    const bus = new EventBus();
    let calls = 0;
    bus.on('error', () => {
      calls++;
      throw new Error('again');
    });
    bus.on('x', () => {
      throw new Error('first');
    });
    expect(() => bus.emit('x')).not.toThrow();
    expect(calls).toBe(1);
  });

  it('listeners may subscribe/unsubscribe during emit without affecting that delivery', () => {
    const bus = new EventBus();
    const seen = [];
    const unsubB = bus.on('e', () => seen.push('a'));
    bus.on('e', () => {
      seen.push('b');
      unsubB();
      bus.on('e', () => seen.push('late'));
    });
    bus.emit('e');
    expect(seen).toEqual(['a', 'b']);
    bus.emit('e');
    expect(seen).toEqual(['a', 'b', 'b', 'late']);
  });

  it('onAny receives (payload, evt); clear removes everything; non-functions are rejected', () => {
    const bus = new EventBus();
    const seen = [];
    const off = bus.onAny((p, evt) => seen.push([evt, p]));
    bus.emit('x', 1);
    bus.emit('y', 2);
    off();
    bus.emit('z', 3);
    expect(seen).toEqual([['x', 1], ['y', 2]]);
    bus.on('q', () => {});
    bus.clear();
    expect(bus.listenerCount()).toBe(0);
    expect(() => bus.on('q', 5)).toThrow(TypeError);
  });
});

describe('SimClock', () => {
  it('has the documented defaults and rejects play() without a duration', () => {
    const c = new SimClock();
    expect(c.tSec).toBe(0);
    expect(c.playing).toBe(false);
    expect(c.speed).toBe(1);
    expect(c.durationSec).toBe(0);
    expect(c.play()).toBe(false);
    expect(c.playing).toBe(false);
    expect(c.tick(1)).toBe(false);
    expect(c.progress).toBe(0);
  });

  it('tick advances sim time by dt * timeScale * speed and stops at the end', () => {
    const c = new SimClock(null, { maxTickDt: 10 });
    c.setDuration(600, 25); // quake: 600 s @ 25x
    expect(c.timeScale).toBe(25);
    c.play();
    c.tick(1);
    expect(c.tSec).toBeCloseTo(25, 9);
    c.setSpeed(4);
    c.tick(0.1);
    expect(c.tSec).toBeCloseTo(25 + 0.1 * 25 * 4, 9);
    c.setSpeed(1);
    for (let i = 0; i < 400; i++) c.tick(0.1);
    expect(c.tSec).toBe(600);
    expect(c.playing).toBe(false);
    expect(c.ended).toBe(true);
    expect(c.progress).toBe(1);
  });

  it('a scenario plays through in about 24 s at 1x for every default timing', () => {
    for (const [type, t] of Object.entries(DEFAULT_SCENARIO_TIMING)) {
      expect(t.durationSec / t.timeScale).toBeCloseTo(24, 0);
      const c = new SimClock();
      c.setDuration(t.durationSec, t.timeScale);
      c.play();
      let real = 0;
      while (c.playing && real < 100) {
        c.tick(0.05);
        real += 0.05;
      }
      expect(real).toBeGreaterThan(23);
      expect(real).toBeLessThan(25);
      expect(type).toBeTruthy();
    }
    expect(DEFAULT_SCENARIO_TIMING.earthquake).toEqual({ durationSec: 600, timeScale: 25 });
    expect(DEFAULT_SCENARIO_TIMING.tsunami).toEqual({ durationSec: 7200, timeScale: 300 });
    expect(DEFAULT_SCENARIO_TIMING.flood).toEqual({ durationSec: 43200, timeScale: 1800 });
    expect(DEFAULT_SCENARIO_TIMING.landslide).toEqual({ durationSec: 21600, timeScale: 900 });
    expect(DEFAULT_SCENARIO_TIMING.cyclone).toEqual({ durationSec: 86400, timeScale: 3600 });
  });

  it('caps one tick (tab in background) and ignores non-positive deltas', () => {
    const c = new SimClock();
    c.setDuration(1000, 1);
    c.play();
    c.tick(30);
    expect(c.tSec).toBeCloseTo(0.25, 9);
    expect(c.tick(0)).toBe(false);
    expect(c.tick(-1)).toBe(false);
    expect(c.tick(NaN)).toBe(false);
  });

  it('pause/toggle/restart/seek/setSpeed behave and clamp', () => {
    const c = new SimClock();
    c.setDuration(100, 10);
    expect(c.toggle()).toBe(true);
    c.tick(0.2);
    c.pause();
    const t = c.tSec;
    c.tick(0.2);
    expect(c.tSec).toBe(t);
    c.seek(50);
    expect(c.tSec).toBe(50);
    c.seek(-5);
    expect(c.tSec).toBe(0);
    c.play();
    c.seek(1e9);
    expect(c.tSec).toBe(100);
    expect(c.playing).toBe(false);
    c.play(); // at the end: restarts from 0
    expect(c.tSec).toBe(0);
    expect(c.playing).toBe(true);
    c.restart();
    expect(c.tSec).toBe(0);
    expect(c.playing).toBe(false);
    c.setSpeed(100);
    expect(c.speed).toBe(16);
    c.setSpeed(0.001);
    expect(c.speed).toBe(0.25);
    c.setSpeed('x');
    expect(c.speed).toBe(1);
    c.setSpeed(1);
    expect(c.stepSpeed(1)).toBe(2);
    expect(c.stepSpeed(1)).toBe(4);
    expect(c.stepSpeed(-1)).toBe(2);
    c.setSpeed(0.25);
    expect(c.stepSpeed(-1)).toBe(0.25);
    c.setSpeed(16);
    expect(c.stepSpeed(1)).toBe(16);
    expect(SPEED_STEPS).toEqual([0.25, 0.5, 1, 2, 4, 8, 16]);
  });

  it('format gives HH:MM:SS, or MM:SS below one hour', () => {
    const c = new SimClock();
    expect(c.format(0)).toBe('00:00');
    expect(c.format(59.9)).toBe('00:59');
    expect(c.format(61)).toBe('01:01');
    expect(c.format(3599)).toBe('59:59');
    expect(c.format(3600)).toBe('01:00:00');
    expect(c.format(43200)).toBe('12:00:00');
    expect(c.format(86399)).toBe('23:59:59');
    expect(c.format(-4)).toBe('00:00');
    expect(c.format(NaN)).toBe('00:00');
    c.setDuration(7200, 1);
    c.seek(3725);
    expect(c.format()).toBe('01:02:05');
    expect(formatSimTime(90061)).toBe('25:01:01');
  });

  it('emits time:changed {tSec, playing, speed, durationSec} on every change (all constructor forms)', () => {
    const bus = new EventBus();
    const events = [];
    bus.on('time:changed', (e) => events.push(e));
    for (const clock of [new SimClock(bus), new SimClock({ bus }), new SimClock(bus, { speed: 2 })]) {
      events.length = 0;
      clock.setDuration(100, 10);
      clock.play();
      clock.tick(0.1);
      clock.setSpeed(4);
      clock.pause();
      clock.seek(10);
      clock.restart();
      expect(events.length).toBe(7);
      expect(Object.keys(events[0]).sort()).toEqual(['durationSec', 'playing', 'speed', 'tSec']);
      expect(events[0]).toMatchObject({ tSec: 0, playing: false, durationSec: 100 });
      expect(events[3].speed).toBe(4);
      expect(events[2].tSec).toBeGreaterThan(0);
      expect(events[2].playing).toBe(true);
    }
    const c2 = new SimClock(bus, { speed: 2 });
    expect(c2.speed).toBe(2);
    c2.clear();
    expect(c2.durationSec).toBe(0);
  });
});

describe('rng', () => {
  it('hash32 is deterministic, well spread and handles non-strings', () => {
    expect(hash32('w123456')).toBe(hash32('w123456'));
    expect(hash32('w123456')).not.toBe(hash32('w123457'));
    expect(hash32(5)).toBe(hash32('5'));
    expect(hash32('')).toBeGreaterThanOrEqual(0);
    expect(hash32('abc')).toBeLessThan(2 ** 32);
    // known value guards against accidental algorithm changes (same on every platform)
    expect(hash32('puducherry')).toBe(2954212862);
    expect(hash32('w123456')).toBe(2693180202);
    expect(hash32('')).toBe(2872998923);
    expect(hashUnit('w123456', 'height')).toBeCloseTo(0.7493383137043566, 14);
    expect(hashUnit('r16127659', 'jitter')).toBeCloseTo(0.17850055266171694, 14);
    const seen = new Set();
    for (let i = 0; i < 5000; i++) seen.add(hash32(`w${i}`));
    expect(seen.size).toBe(5000);
  });

  it('hashUnit is in [0,1), uniform enough, salt-sensitive and reproducible', () => {
    let min = 1;
    let max = 0;
    let sum = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const v = hashUnit(`w${i}`, 'height');
      min = Math.min(min, v);
      max = Math.max(max, v);
      sum += v;
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(min).toBeLessThan(0.001);
    expect(max).toBeGreaterThan(0.999);
    expect(sum / N).toBeGreaterThan(0.49);
    expect(sum / N).toBeLessThan(0.51);
    expect(hashUnit('w1', 'a')).not.toBe(hashUnit('w1', 'b'));
    expect(hashUnit('w1', 'a')).toBe(hashUnit('w1', 'a'));
    expect(hashUnit('w1')).toBe(hashUnit('w1', ''));
    const r = hashRange('w1', 's', 10, 20);
    expect(r).toBeGreaterThanOrEqual(10);
    expect(r).toBeLessThan(20);
  });

  it('mulberry32 reproduces the same sequence per seed and differs between seeds', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    const c = mulberry32(12346);
    const sa = Array.from({ length: 50 }, () => a());
    const sb = Array.from({ length: 50 }, () => b());
    const sc = Array.from({ length: 50 }, () => c());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    for (const v of sa) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    // frozen reference values (algorithm is the standard mulberry32)
    const m42 = mulberry32(42);
    expect([m42(), m42(), m42()]).toEqual([0.6011037519201636, 0.44829055899754167, 0.8524657934904099]);
    expect(mulberry32(1)()).toBeCloseTo(0.6270739405881613, 12);
    expect(mulberry32(0)()).toBeCloseTo(0.26642920868471265, 12);
  });

  it('createRng helpers are deterministic and in range; Math.random is never used', () => {
    const spy = vi.spyOn(Math, 'random');
    const r1 = createRng('seed');
    const r2 = createRng('seed');
    for (let i = 0; i < 100; i++) {
      expect(r1.float(5, 6)).toBe(r2.float(5, 6));
      const n = r1.int(3, 7);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
      r2.int(3, 7);
    }
    const arr = ['a', 'b', 'c'];
    expect(arr).toContain(r1.pick(arr));
    expect(typeof r1.chance(0.5)).toBe('boolean');
    let s = 0;
    const n = createRng(9);
    for (let i = 0; i < 5000; i++) s += n.normal(10, 2);
    expect(Math.abs(s / 5000 - 10)).toBeLessThan(0.15);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('async helpers', () => {
  it('yieldFrame resolves (setTimeout fallback in Node) and sleep waits', async () => {
    await yieldFrame();
    const t = performance.now();
    await sleep(20);
    expect(performance.now() - t).toBeGreaterThanOrEqual(15);
  });

  it('createYielder only yields after the time budget', async () => {
    const y = createYielder(15);
    expect(y()).toBe(false);
    await sleep(25);
    const r = y();
    expect(r).toBeInstanceOf(Promise);
    expect(await r).toBe(true);
    expect(y()).toBe(false);
  });

  it('createProgress aggregates weighted stages monotonically (array and named weights)', () => {
    const seen = [];
    const p = createProgress((pct, label) => seen.push([pct, label]), [1, 3]);
    p.stage(0)(50, 'a');
    expect(p.pct).toBeCloseTo(12.5, 9);
    p.stage(1)(100, 'b');
    expect(p.pct).toBeCloseTo(12.5 + 75, 9);
    p.stage(1)(10, 'regress');
    expect(p.pct).toBeCloseTo(87.5, 9); // never decreases
    p.stage(0)(100);
    expect(p.pct).toBeCloseTo(100, 9);
    expect(seen[0]).toEqual([12.5, 'a']);
    for (let i = 1; i < seen.length; i++) expect(seen[i][0]).toBeGreaterThanOrEqual(seen[i - 1][0]);
    const named = createProgress(null, { dem: 1, roads: 1 });
    named.report('dem', 100);
    expect(named.pct).toBeCloseTo(50, 9);
    named.complete();
    expect(named.pct).toBe(100);
    expect(() => named.stage('nope')).toThrow(RangeError);
    expect(clampPct(-3)).toBe(0);
    expect(clampPct(140)).toBe(100);
    expect(clampPct(NaN)).toBe(0);
  });

  it('runPool limits concurrency, keeps order, and supports settle mode', async () => {
    let active = 0;
    let peak = 0;
    const out = await runPool([1, 2, 3, 4, 5, 6, 7, 8], 3, async (x) => {
      active++;
      peak = Math.max(peak, active);
      await sleep(5 + (x % 3) * 3);
      active--;
      return x * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(peak).toBe(3);
    const settled = await runPool([1, 2, 3], 2, async (x) => {
      if (x === 2) throw new Error('bad');
      return x;
    }, { settle: true });
    expect(settled.map((s) => s.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    await expect(runPool([1, 2], 1, async () => {
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await runPool([], 4, async () => 1)).toEqual([]);
  });
});

describe('log', () => {
  it('respects levels, buffers entries, notifies subscribers and can bind a source', () => {
    setLogConsole(false);
    clearLogBuffer();
    setLogLevel('warn');
    expect(getLogLevel()).toBe('warn');
    const seen = [];
    const off = onLog((e) => seen.push(e));
    log.debug('src', 'hidden');
    log.info('src', 'hidden');
    log.warn('src', 'shown', { a: 1 });
    createLogger('bound').error('bad', new Error('x'));
    off();
    log.warn('src', 'not seen by subscriber');
    const buf = getLogBuffer();
    expect(buf.map((e) => e.level)).toEqual(['warn', 'error', 'warn']);
    expect(buf[0].message).toBe('shown {"a":1}');
    expect(buf[1].source).toBe('bound');
    expect(buf[1].message).toBe('bad x');
    expect(seen).toHaveLength(2);
    setLogLevel('debug');
    log.debug('src', 'now visible');
    expect(getLogBuffer().at(-1).message).toBe('now visible');
    expect(() => setLogLevel('loud')).toThrow();
    setLogLevel('silent');
    setLogConsole(true);
  });
});

describe('pickRef', () => {
  it('builds and compares PickRefs', () => {
    const a = makePickRef('buildings', 'building', 'w1', 5, { x: 1 });
    expect(a).toEqual({ layer: 'buildings', kind: 'building', id: 'w1', index: 5, extra: { x: 1 } });
    expect(makePickRef('roads', 'road', 'r1')).toEqual({ layer: 'roads', kind: 'road', id: 'r1' });
    expect(isPickRef(a)).toBe(true);
    expect(isPickRef({ layer: 'x', kind: 'nonsense', id: 1 })).toBe(false);
    expect(isPickRef(null)).toBe(false);
    expect(samePickRef(a, { layer: 'buildings', kind: 'building', id: 'w1' })).toBe(true);
    expect(samePickRef(a, makePickRef('buildings', 'building', 'w2'))).toBe(false);
    expect(samePickRef(null, null)).toBe(true);
    expect(samePickRef(a, null)).toBe(false);
    expect(pickRefKey(a)).toBe('buildings:building:w1');
  });
});
