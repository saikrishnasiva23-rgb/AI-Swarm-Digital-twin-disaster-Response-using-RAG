import { describe, it, expect } from 'vitest';
import { SIM_BBOX } from '../../src/config/region.js';
import { Grid } from '../../src/geo/Grid.js';
import {
  createTwinState, DirtyList, CHANGED_NONE, CHANGED_ALL, CHANGED_KEYS, newChanged, mergeChanged, anyChanged,
  resetDirty, resetDynamicState, resizeBuildingState, emptySummary, stateByteSize, FIELD_NAMES, RISK_FIELD_NAMES,
} from '../../src/core/TwinState.js';

const grid = Grid.fromBBox(SIM_BBOX, 40);

describe('createTwinState (ARCHITECTURE section 9 shape and sizes)', () => {
  const N = 60000;
  const E = 40000;
  const s = createTwinState({ grid, buildingCount: N, edgeCount: E });

  it('has every documented top-level member', () => {
    expect(Object.keys(s).sort()).toEqual(['buildings', 'evacuation', 'facilities', 'fields', 'hospitals', 'overrides', 'roads', 'scenario', 'shelters', 'summary', 'time', 'version', 'zones']);
    expect(s.version).toBe(0);
    expect(s.time).toEqual({ tSec: 0, durationSec: 0, playing: false, speed: 1 });
    expect(s.scenario).toBeNull();
    expect(s.zones).toEqual([]);
    expect(s.hospitals).toBeInstanceOf(Map);
    expect(s.shelters).toBeInstanceOf(Map);
    expect(s.facilities).toBeInstanceOf(Map);
    expect(s.evacuation).toEqual({ origins: [], routes: [], planVersion: 0, lastReplanReason: null });
  });

  it('allocates all fields as Float32Array(grid.size), including the 7 risk layers', () => {
    expect(FIELD_NAMES).toEqual([
      'floodDepth', 'tsunamiDepth', 'quakeMMI', 'quakePGA', 'landslideDepth', 'windSpeed', 'rainRate', 'surgeDepth', 'hazard',
      'populationDensity', 'populationExposed', 'floodSusceptibility', 'landslideSusceptibility', 'tsunamiSusceptibility',
    ]);
    for (const k of FIELD_NAMES) {
      expect(s.fields[k]).toBeInstanceOf(Float32Array);
      expect(s.fields[k].length).toBe(grid.size);
    }
    expect(Object.keys(s.fields.risk)).toEqual(['overall', 'flood', 'infrastructure', 'population', 'road', 'hospital', 'shelter']);
    expect(RISK_FIELD_NAMES).toEqual(Object.keys(s.fields.risk));
    for (const k of RISK_FIELD_NAMES) {
      expect(s.fields.risk[k]).toBeInstanceOf(Float32Array);
      expect(s.fields.risk[k].length).toBe(grid.size);
    }
  });

  it('buildings and roads blocks have the documented typed arrays and lengths', () => {
    const b = s.buildings;
    expect(b.n).toBe(N);
    expect(b.exposure).toBeInstanceOf(Float32Array);
    expect(b.hazardValue).toBeInstanceOf(Float32Array);
    expect(b.damage).toBeInstanceOf(Uint8Array);
    expect(b.risk).toBeInstanceOf(Uint8Array);
    expect(b.affectedPop).toBeInstanceOf(Float32Array);
    for (const k of ['exposure', 'hazardValue', 'damage', 'risk', 'affectedPop']) expect(b[k].length).toBe(N);
    expect(b.dirty).toBeInstanceOf(DirtyList);
    expect(b.dirty.capacity).toBe(N);
    const r = s.roads;
    expect(r.n).toBe(E);
    for (const k of ['status', 'cause', 'traffic', 'risk', 'manualBlock']) {
      expect(r[k]).toBeInstanceOf(Uint8Array);
      expect(r[k].length).toBe(E);
    }
    for (const k of ['hazardDepth', 'speedFactor']) {
      expect(r[k]).toBeInstanceOf(Float32Array);
      expect(r[k].length).toBe(E);
    }
    expect(r.speedFactor.every((v) => v === 1)).toBe(true);
    expect(r.dirty.capacity).toBe(E);
  });

  it('summary and overrides defaults', () => {
    expect(s.summary).toEqual(emptySummary());
    expect(s.summary.status).toBe('STANDBY');
    expect(s.summary.buildingsDamaged).toEqual({ minor: 0, moderate: 0, severe: 0, collapsed: 0 });
    for (const k of ['riskLevel', 'riskScore', 'affectedAreaKm2', 'affectedPopulation', 'exposedPopulation', 'buildingsExposed',
      'roadsBlocked', 'roadsRestricted', 'roadsFlooded', 'hospitalsAffected', 'hospitalsOperational', 'sheltersSafe',
      'sheltersUnsafe', 'maxFloodDepthM', 'waterLevelM', 'maxMMI', 'maxWindMs']) expect(s.summary[k]).toBe(0);
    expect(s.summary.narrative).toBe('');
    expect(s.overrides.roads).toBeInstanceOf(Map);
    expect(s.overrides.traffic).toBeInstanceOf(Map);
    expect(s.overrides.buildings).toBeInstanceOf(Map);
    expect(s.overrides.hospitals).toBeInstanceOf(Map);
    expect(s.overrides.shelters).toBeInstanceOf(Map);
    expect(s.overrides.zones).toBeNull();
    expect(s.overrides.populationImpact).toBeNull();
    expect(s.overrides.routes).toBeNull();
    expect(emptySummary()).not.toBe(emptySummary()); // fresh object each time
  });

  it('total typed-array memory matches the documented layout (about 57 MB of grid fields at full size)', () => {
    const perField = grid.size * 4;
    const expected = 21 * perField // 14 fields + 7 risk layers
      + N * (4 + 4 + 1 + 1 + 4 + 5) // building arrays + dirty list (idx 4 + seen 1)
      + E * (1 + 1 + 1 + 1 + 4 + 4 + 1 + 5); // road arrays + dirty list
    expect(stateByteSize(s)).toBe(expected);
    expect(stateByteSize(s)).toBeLessThan(70e6);
    expect(grid.size).toBe(674154);
  });

  it('rejects a missing grid and supports zero buildings/edges', () => {
    expect(() => createTwinState({ grid: null })).toThrow();
    const empty = createTwinState({ grid: { size: 100 } });
    expect(empty.buildings.n).toBe(0);
    expect(empty.roads.n).toBe(0);
    expect(empty.fields.floodDepth.length).toBe(100);
  });
});

describe('ChangedFlags', () => {
  it('CHANGED_NONE / CHANGED_ALL are frozen and cover exactly the 11 documented flags', () => {
    const keys = ['scenario', 'fields', 'buildings', 'roads', 'hospitals', 'shelters', 'facilities', 'zones', 'evacuation', 'summary', 'overrides'];
    expect(CHANGED_KEYS).toEqual(keys);
    expect(Object.keys(CHANGED_NONE)).toEqual(keys);
    expect(Object.keys(CHANGED_ALL)).toEqual(keys);
    expect(keys.every((k) => CHANGED_NONE[k] === false)).toBe(true);
    expect(keys.every((k) => CHANGED_ALL[k] === true)).toBe(true);
    expect(Object.isFrozen(CHANGED_NONE)).toBe(true);
    expect(Object.isFrozen(CHANGED_ALL)).toBe(true);
    expect(anyChanged(CHANGED_NONE)).toBe(false);
    expect(anyChanged(CHANGED_ALL)).toBe(true);
  });

  it('newChanged / mergeChanged', () => {
    const c = newChanged();
    expect(anyChanged(c)).toBe(false);
    expect(Object.isFrozen(c)).toBe(false);
    c.roads = true;
    expect(CHANGED_NONE.roads).toBe(false);
    expect(newChanged(true)).toEqual({ ...CHANGED_ALL });
    expect(newChanged({ zones: true, bogus: true })).toEqual({ ...CHANGED_NONE, zones: true });
    const t = newChanged({ fields: true });
    mergeChanged(t, { zones: true, roads: false });
    expect(t).toEqual({ ...CHANGED_NONE, fields: true, zones: true });
  });
});

describe('DirtyList', () => {
  it('de-duplicates, ignores out-of-range, tracks count and iterates', () => {
    const d = new DirtyList(10);
    expect(d.isEmpty).toBe(true);
    d.mark(3);
    d.mark(3);
    d.mark(7);
    d.mark(-1);
    d.mark(10);
    d.mark(99);
    expect(d.count).toBe(2);
    expect(Array.from(d.idx.subarray(0, d.count))).toEqual([3, 7]);
    expect(d.isEmpty).toBe(false);
    const seen = [];
    d.forEach((i) => seen.push(i));
    expect(seen).toEqual([3, 7]);
    expect(d.idx).toBeInstanceOf(Uint32Array);
  });

  it('can never overflow its capacity even when marked repeatedly', () => {
    const d = new DirtyList(5);
    for (let rep = 0; rep < 100; rep++) for (let i = 0; i < 5; i++) d.mark(i);
    expect(d.count).toBe(5);
  });

  it('markAll sets full, ignores further marks and visits every index; reset clears everything', () => {
    const d = new DirtyList(6);
    d.mark(1);
    d.markAll();
    expect(d.full).toBe(true);
    d.mark(2);
    expect(d.count).toBe(1);
    const seen = [];
    d.forEach((i) => seen.push(i));
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
    d.reset();
    expect(d.full).toBe(false);
    expect(d.count).toBe(0);
    d.mark(1); // re-markable after reset (dedupe flags cleared)
    d.mark(2);
    expect(d.count).toBe(2);
    d.reset();
    expect(d.isEmpty).toBe(true);
  });

  it('resize keeps marks that still fit and keeps the full flag', () => {
    const d = new DirtyList(10);
    d.mark(2);
    d.mark(9);
    d.resize(5);
    expect(d.capacity).toBe(5);
    expect(Array.from(d.idx.subarray(0, d.count))).toEqual([2]);
    d.resize(20);
    d.mark(19);
    expect(d.count).toBe(2);
    d.markAll();
    d.resize(30);
    expect(d.full).toBe(true);
    expect(new DirtyList(0).count).toBe(0);
  });
});

describe('state reset helpers', () => {
  it('resetDirty clears building and road dirty lists', () => {
    const s = createTwinState({ grid: { size: 50 }, buildingCount: 10, edgeCount: 10 });
    s.buildings.dirty.mark(1);
    s.roads.dirty.markAll();
    resetDirty(s);
    expect(s.buildings.dirty.isEmpty).toBe(true);
    expect(s.roads.dirty.isEmpty).toBe(true);
  });

  it('resetDynamicState zeroes scenario data, keeps static baselines/overrides, bumps version and marks all dirty', () => {
    const s = createTwinState({ grid: { size: 50 }, buildingCount: 10, edgeCount: 10 });
    s.fields.floodDepth.fill(2);
    s.fields.risk.overall.fill(0.5);
    s.fields.populationExposed.fill(3);
    s.fields.populationDensity.fill(7);
    s.fields.floodSusceptibility.fill(0.3);
    s.buildings.damage.fill(2);
    s.buildings.exposure.fill(1);
    s.roads.status.fill(2);
    s.roads.speedFactor.fill(0.1);
    s.roads.manualBlock[3] = 1;
    s.scenario = { id: 'x' };
    s.zones = [{ id: 'z' }];
    s.summary.status = 'RUNNING';
    s.evacuation.routes = [{ id: 'r' }];
    s.evacuation.planVersion = 4;
    s.overrides.roads.set('r1', { status: 2 });
    s.time.tSec = 99;
    const v = s.version;
    resetDynamicState(s);
    expect(s.fields.floodDepth.every((x) => x === 0)).toBe(true);
    expect(s.fields.risk.overall.every((x) => x === 0)).toBe(true);
    expect(s.fields.populationExposed.every((x) => x === 0)).toBe(true);
    expect(s.fields.populationDensity.every((x) => x === 7)).toBe(true);
    expect(s.fields.floodSusceptibility.every((x) => Math.abs(x - 0.3) < 1e-6)).toBe(true);
    expect(s.buildings.damage.every((x) => x === 0)).toBe(true);
    expect(s.buildings.exposure.every((x) => x === 0)).toBe(true);
    expect(s.roads.status.every((x) => x === 0)).toBe(true);
    expect(s.roads.speedFactor.every((x) => x === 1)).toBe(true);
    expect(s.roads.manualBlock[3]).toBe(1);
    expect(s.scenario).toBeNull();
    expect(s.zones).toEqual([]);
    expect(s.summary).toEqual(emptySummary());
    expect(s.evacuation).toEqual({ origins: [], routes: [], planVersion: 4, lastReplanReason: null });
    expect(s.overrides.roads.get('r1')).toEqual({ status: 2 });
    expect(s.time.tSec).toBe(0);
    expect(s.version).toBe(v + 1);
    expect(s.buildings.dirty.full).toBe(true);
    expect(s.roads.dirty.full).toBe(true);
  });

  it('resizeBuildingState preserves data, zero-fills growth and re-creates a full dirty list', () => {
    const s = createTwinState({ grid: { size: 10 }, buildingCount: 4, edgeCount: 0 });
    s.buildings.exposure.set([0.1, 0.2, 0.3, 0.4]);
    s.buildings.damage.set([1, 2, 3, 4]);
    s.buildings.dirty.mark(2);
    const b = resizeBuildingState(s, 7);
    expect(b.n).toBe(7);
    expect(Array.from(b.damage)).toEqual([1, 2, 3, 4, 0, 0, 0]);
    expect(b.exposure[3]).toBeCloseTo(0.4, 6);
    expect(b.exposure[6]).toBe(0);
    expect(b.dirty.capacity).toBe(7);
    expect(b.dirty.full).toBe(true);
    resizeBuildingState(s, 2);
    expect(s.buildings.damage).toHaveLength(2);
    expect(Array.from(s.buildings.damage)).toEqual([1, 2]);
    expect(resizeBuildingState(s, 2)).toBe(s.buildings);
  });
});
