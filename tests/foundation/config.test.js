import { describe, it, expect } from 'vitest';
import region, {
  CENTER, CENTER_LAT, CENTER_LON, SIM_BBOX, CORE_BBOX, bboxToArray, bboxToObject, bboxContains, DEFAULT_EXAGGERATION,
  CELL_METERS,
} from '../../src/config/region.js';
import * as E from '../../src/config/enums.js';
import {
  RISK_COLORS, RISK_RAMP, CLASSIFICATION_COLORS, UI_COLORS, hexToRgb, rgbToHex, rgbToCss, toCss, rampColor, rampCss,
  buildRampLUT, riskColor, riskColorRgb, riskScoreRgb, riskScoreCss, classificationColor, normalizeStops,
} from '../../src/config/palette.js';
import { parseOptions, resolveOptions, QUALITY_PRESETS } from '../../src/config/options.js';
import { LAYER_GROUPS, LAYER_META, groupOfLayer } from '../../src/config/layers.js';

describe('region', () => {
  it('re-exports config/region.json (JSON import works in Node/vitest) and is frozen', () => {
    expect(region.name).toBe('Puducherry');
    expect(CENTER).toEqual([79.8083, 11.9416]);
    expect(CENTER_LON).toBe(79.8083);
    expect(CENTER_LAT).toBe(11.9416);
    expect(SIM_BBOX).toMatchObject({ west: 79.6, south: 11.8, east: 79.92, north: 12.08 });
    expect(CORE_BBOX.west).toBe(79.74);
    expect(CELL_METERS).toBe(40);
    expect(DEFAULT_EXAGGERATION).toBe(2);
    expect(Object.isFrozen(region)).toBe(true);
    expect(Object.isFrozen(region.regions.sim)).toBe(true);
    expect(region.regions.buildingsExtra).toHaveLength(1);
  });

  it('bbox helpers convert and test containment', () => {
    expect(bboxToArray(SIM_BBOX)).toEqual([79.6, 11.8, 79.92, 12.08]);
    expect(bboxToArray([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(bboxToObject([1, 2, 3, 4])).toEqual({ west: 1, south: 2, east: 3, north: 4 });
    expect(bboxContains(SIM_BBOX, ...CENTER)).toBe(true);
    expect(bboxContains(CORE_BBOX, 79.6, 11.9)).toBe(false);
  });
});

describe('enums (ARCHITECTURE section 7)', () => {
  it('numeric codes and name arrays line up exactly', () => {
    expect(E.RiskLevel).toEqual({ LOW: 0, MODERATE: 1, HIGH: 2, SEVERE: 3, CRITICAL: 4 });
    expect(E.RISK_LEVEL_NAMES).toEqual(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'CRITICAL']);
    expect(E.TrafficLevel).toEqual({ LOW: 0, MEDIUM: 1, HIGH: 2, BLOCKED: 3 });
    expect(E.TRAFFIC_LEVEL_NAMES[E.TrafficLevel.BLOCKED]).toBe('BLOCKED');
    expect(E.RoadStatus).toEqual({ OPEN: 0, RESTRICTED: 1, BLOCKED: 2 });
    expect(E.RoadCause).toEqual({ NONE: 0, FLOOD: 1, TSUNAMI: 2, QUAKE_DAMAGE: 3, LANDSLIDE: 4, WIND_DEBRIS: 5, MANUAL: 6, EXTERNAL: 7 });
    expect(E.DamageState).toEqual({ NONE: 0, MINOR: 1, MODERATE: 2, SEVERE: 3, COLLAPSED: 4 });
    for (const [obj, names] of [
      [E.RiskLevel, E.RISK_LEVEL_NAMES], [E.TrafficLevel, E.TRAFFIC_LEVEL_NAMES], [E.RoadStatus, E.ROAD_STATUS_NAMES],
      [E.RoadCause, E.ROAD_CAUSE_NAMES], [E.DamageState, E.DAMAGE_STATE_NAMES],
    ]) {
      for (const [k, v] of Object.entries(obj)) expect(names[v]).toBe(k);
      expect(names).toHaveLength(Object.keys(obj).length);
    }
  });

  it('string enums', () => {
    expect(E.CLASSIFICATION_NAMES).toEqual(['REAL', 'ESTIMATED', 'SIMULATED', 'CONFIGURED']);
    expect(E.EMERGENCY_STATUS_NAMES).toEqual(['ACTIVE', 'LIMITED', 'DIVERTED', 'OFFLINE']);
    expect(E.ACCESSIBILITY_NAMES).toEqual(['OPEN', 'LIMITED', 'CUT_OFF']);
    expect(E.SHELTER_STATUS_NAMES).toEqual(['OPEN', 'FILLING', 'FULL', 'UNSAFE', 'CLOSED']);
    expect(E.SCENARIO_TYPES).toEqual(['flood', 'earthquake', 'cyclone', 'landslide', 'tsunami']);
    expect(E.RISK_MODES).toEqual(['overall', 'flood', 'infrastructure', 'population', 'road', 'hospital', 'shelter']);
    expect(E.PICK_KINDS).toHaveLength(11);
    expect(E.PICK_KINDS).toContain('anchor');
    expect(E.ScenarioType.TSUNAMI).toBe('tsunami');
    expect(E.RunStatus.STANDBY).toBe('STANDBY');
    expect(E.isEnumValue(E.ScenarioType, 'flood')).toBe(true);
    expect(E.isEnumValue(E.ScenarioType, 'volcano')).toBe(false);
    expect(Object.isFrozen(E.RiskLevel)).toBe(true);
  });

  it('layer ids: 17 operator toggles + extras, exact strings', () => {
    expect(E.OPERATOR_LAYER_IDS).toHaveLength(17);
    expect(E.OPERATOR_LAYER_IDS).toEqual([
      'buildings', 'roads', 'terrain', 'hospitals', 'shelters', 'population', 'traffic', 'floodRisk', 'earthquakeRisk',
      'cyclonePath', 'landslideRisk', 'tsunamiInundation', 'damageZones', 'evacuationRoutes', 'emergencyFacilities',
      'coastline', 'waterBodies',
    ]);
    expect(E.LAYER_IDS).toHaveLength(21);
    expect(E.LAYER_IDS.slice(17)).toEqual(['riskHeatmap', 'landmarks', 'urbanAreas', 'osmBuildings3d']);
    expect(new Set(Object.values(E.LayerId))).toEqual(new Set(E.LAYER_IDS));
  });

  it('toRiskLevel thresholds <.2 <.4 <.6 <.8 >=.8', () => {
    const cases = [[0, 0], [0.1999, 0], [0.2, 1], [0.3999, 1], [0.4, 2], [0.5999, 2], [0.6, 3], [0.7999, 3], [0.8, 4], [1, 4], [5, 4], [-1, 0], [NaN, 0]];
    for (const [s, lvl] of cases) expect(E.toRiskLevel(s)).toBe(lvl);
    expect(E.riskLevelName(3)).toBe('SEVERE');
    expect(E.riskLevelName(99)).toBe('CRITICAL');
    expect(E.riskLevelName(-3)).toBe('LOW');
    expect(E.riskLevelCentre(0)).toBeCloseTo(0.1, 12);
    expect(E.riskLevelCentre(4)).toBeCloseTo(0.9, 12);
    for (let l = 0; l < 5; l++) expect(E.toRiskLevel(E.riskLevelCentre(l))).toBe(l);
  });
});

describe('palette', () => {
  it('has the section-7 colours', () => {
    expect(RISK_COLORS).toEqual(['#22c55e', '#eab308', '#f97316', '#ef4444', '#c026d3']);
    expect(CLASSIFICATION_COLORS).toEqual({ REAL: '#38bdf8', ESTIMATED: '#fbbf24', SIMULATED: '#f472b6', CONFIGURED: '#a3a3a3' });
    expect(UI_COLORS.bg).toBe('#05080f');
    expect(UI_COLORS.panel).toBe('#0b1220');
    expect(UI_COLORS.border).toBe('#1b2a44');
    expect(UI_COLORS.accent).toBe('#22d3ee');
    expect(classificationColor('REAL')).toBe('#38bdf8');
    expect(classificationColor('WAT')).toBe('#a3a3a3');
  });

  it('colour conversions', () => {
    expect(hexToRgb('#22c55e')).toEqual([34, 197, 94]);
    expect(hexToRgb('fff')).toEqual([255, 255, 255]);
    expect(() => hexToRgb('#12')).toThrow();
    expect(rgbToHex([34, 197, 94])).toBe('#22c55e');
    expect(rgbToHex([300, -4, 12.4])).toBe('#ff000c');
    expect(rgbToCss([34.4, 197, 94])).toBe('rgb(34,197,94)');
    expect(rgbToCss([1, 2, 3], 0.5)).toBe('rgba(1,2,3,0.5)');
    expect(toCss('#000000', 1)).toBe('rgb(0,0,0)');
  });

  it('rampColor interpolates linearly, clamps, and supports positioned stops', () => {
    expect(rampColor(0, RISK_RAMP)).toEqual([34, 197, 94]);
    expect(rampColor(1, RISK_RAMP)).toEqual(hexToRgb('#c026d3'));
    expect(rampColor(0.25, RISK_RAMP)).toEqual(hexToRgb('#eab308')); // 5 evenly spaced stops: t=.25 is the 2nd
    const mid = rampColor(0.125, RISK_RAMP);
    const a = hexToRgb('#22c55e');
    const b = hexToRgb('#eab308');
    for (let i = 0; i < 3; i++) expect(mid[i]).toBeCloseTo((a[i] + b[i]) / 2, 9);
    expect(rampColor(-5, RISK_RAMP)).toEqual(rampColor(0, RISK_RAMP));
    expect(rampColor(9, RISK_RAMP)).toEqual(rampColor(1, RISK_RAMP));
    expect(rampColor(NaN, RISK_RAMP)).toEqual(rampColor(0, RISK_RAMP));
    const pos = [{ t: 0, color: '#000000' }, { t: 0.1, color: '#ffffff' }, { t: 1, color: [255, 0, 0] }];
    expect(rampColor(0.05, pos)).toEqual([127.5, 127.5, 127.5]);
    expect(rampColor(0.1, pos)).toEqual([255, 255, 255]);
    expect(rampColor(0.55, pos)[0]).toBe(255);
    expect(rampColor(0.55, pos)[1]).toBeCloseTo(127.5, 9);
    expect(rampColor(0.7, ['#112233'])).toEqual([17, 34, 51]);
    const out = [0, 0, 0];
    expect(rampColor(0.5, RISK_RAMP, out)).toBe(out);
    expect(rampCss(0, RISK_RAMP)).toBe('rgb(34,197,94)');
    expect(rampCss(0, RISK_RAMP, 0.4)).toBe('rgba(34,197,94,0.4)');
    expect(normalizeStops(['#000000', '#ffffff'])).toEqual([{ t: 0, rgb: [0, 0, 0] }, { t: 1, rgb: [255, 255, 255] }]);
    expect(() => normalizeStops([])).toThrow();
  });

  it('buildRampLUT matches rampColor and risk helpers are consistent', () => {
    const lut = buildRampLUT(RISK_RAMP, 64);
    expect(lut).toHaveLength(256);
    expect(Array.from(lut.slice(0, 4))).toEqual([34, 197, 94, 255]);
    expect(Array.from(lut.slice(-4))).toEqual([...hexToRgb('#c026d3'), 255]);
    const k = 20;
    const c = rampColor(k / 63, RISK_RAMP);
    for (let i = 0; i < 3; i++) expect(lut[4 * k + i]).toBe(Math.round(c[i]));
    expect(riskColor(0)).toBe('#22c55e');
    expect(riskColor(4)).toBe('#c026d3');
    expect(riskColor(40)).toBe('#c026d3');
    expect(riskColorRgb(1)).toEqual([234, 179, 8]);
    expect(riskScoreRgb(0.1)).toEqual(hexToRgb('#22c55e')); // centre of the LOW band
    expect(riskScoreRgb(0.9)).toEqual(hexToRgb('#c026d3'));
    expect(riskScoreCss(0.5, 0.5)).toMatch(/^rgba\(/);
  });
});

describe('parseOptions', () => {
  it('defaults', () => {
    const c = parseOptions('');
    expect(c.quality).toBe('medium');
    expect(c.qualityPreset).toBe(QUALITY_PRESETS.medium);
    expect(c.exaggeration).toBe(2);
    expect(c.nointro).toBe(false);
    expect(c.scenario).toBeNull();
    expect(c.autoplay).toBe(false);
    expect(c.speed).toBe(1);
    expect(c.bridge).toBeNull();
    expect(c.basemap).toBe('dark');
    expect(c.layers).toBeNull();
    expect(c.hide).toBeNull();
    expect(c.debug).toEqual({ enabled: false, stats: false, logLevel: 'warn' });
    expect(c.seed).toBe(1);
    expect(parseOptions()).toEqual(c);
    expect(parseOptions(null)).toEqual(c);
  });

  it('parses the documented parameters from a query string, URLSearchParams and an object', () => {
    const s = '?quality=LOW&exag=3.5&nointro&scenario=Flood&speed=4&bridge=ws://localhost:9001&basemap=satellite&layers=roads,buildings&hide=traffic&debug&stats&seed=42&buildings=1000';
    for (const input of [s, new URLSearchParams(s.slice(1))]) {
      const c = parseOptions(input);
      expect(c.quality).toBe('low');
      expect(c.qualityPreset.resolutionScale).toBeLessThan(1);
      expect(c.exaggeration).toBe(3.5);
      expect(c.nointro).toBe(true);
      expect(c.scenario).toBe('flood');
      expect(c.autoplay).toBe(true); // scenario set -> autoplay by default
      expect(c.speed).toBe(4);
      expect(c.bridge).toBe('ws://localhost:9001');
      expect(c.basemap).toBe('satellite');
      expect(c.layers).toEqual(['roads', 'buildings']);
      expect(c.hide).toEqual(['traffic']);
      expect(c.debug).toEqual({ enabled: true, stats: true, logLevel: 'debug' });
      expect(c.seed).toBe(42);
      expect(c.maxBuildings).toBe(1000);
    }
    const o = parseOptions({ quality: 'high', nointro: true, scenario: 'tsunami', autoplay: false, exaggeration: 1 });
    expect(o.quality).toBe('high');
    expect(o.nointro).toBe(true);
    expect(o.scenario).toBe('tsunami');
    expect(o.autoplay).toBe(false);
    expect(o.exaggeration).toBe(1);
  });

  it('falls back safely on invalid values and clamps ranges', () => {
    const c = parseOptions('?quality=ultra&exag=abc&scenario=volcano&speed=999&bridge=http://evil&basemap=moon&nointro=0&seed=-5');
    expect(c.quality).toBe('medium');
    expect(c.exaggeration).toBe(2);
    expect(c.scenario).toBeNull();
    expect(c.speed).toBe(16);
    expect(c.bridge).toBeNull();
    expect(c.basemap).toBe('dark');
    expect(c.nointro).toBe(false);
    expect(c.seed).toBe(0);
    expect(parseOptions('?exag=99').exaggeration).toBe(10);
    expect(parseOptions('?exag=0').exaggeration).toBe(0.1);
    expect(parseOptions('?basemap=osm').basemap).toBe('streets');
    expect(parseOptions('?basemap=none').basemap).toBe('vector');
    expect(parseOptions('?buildings=all').maxBuildings).toBe(Infinity);
    expect(parseOptions('?scenario=flood&autoplay=0').autoplay).toBe(false);
    expect(parseOptions('?play').autoplay).toBe(true);
  });

  it('resolveOptions completes partial configs and passes full configs through', () => {
    const full = parseOptions('?quality=low');
    expect(resolveOptions(full)).toBe(full);
    expect(resolveOptions({ quality: 'high' }).qualityPreset).toBe(QUALITY_PRESETS.high);
    expect(resolveOptions(undefined).quality).toBe('medium');
    expect(resolveOptions('?nointro').nointro).toBe(true);
  });

  it('quality presets are ordered low < medium < high', () => {
    expect(QUALITY_PRESETS.low.maxBuildings).toBeLessThan(QUALITY_PRESETS.medium.maxBuildings);
    expect(QUALITY_PRESETS.medium.maxBuildings).toBeLessThan(QUALITY_PRESETS.high.maxBuildings);
    expect(QUALITY_PRESETS.high.maxBuildings).toBeLessThanOrEqual(60000);
    expect(QUALITY_PRESETS.low.chunkRadiusDeg).toBeLessThan(QUALITY_PRESETS.high.chunkRadiusDeg);
  });
});

describe('layer metadata (LAYER_GROUPS)', () => {
  it('follows ARCHITECTURE section 7 group order and membership', () => {
    expect(LAYER_GROUPS.map((g) => g.id)).toEqual(['BASE GEOGRAPHY', 'FACILITIES', 'POPULATION & TRAFFIC', 'RISK', 'DISASTER', 'EVACUATION']);
    const byId = Object.fromEntries(LAYER_GROUPS.map((g) => [g.id, g.layers]));
    expect(byId['BASE GEOGRAPHY'].slice(0, 7)).toEqual(['coastline', 'waterBodies', 'terrain', 'urbanAreas', 'roads', 'buildings', 'landmarks']);
    expect(byId.FACILITIES).toEqual(['hospitals', 'shelters', 'emergencyFacilities']);
    expect(byId['POPULATION & TRAFFIC']).toEqual(['population', 'traffic']);
    expect(byId.RISK).toEqual(['riskHeatmap', 'floodRisk', 'earthquakeRisk', 'landslideRisk']);
    expect(byId.DISASTER).toEqual(['tsunamiInundation', 'cyclonePath', 'damageZones']);
    expect(byId.EVACUATION).toEqual(['evacuationRoutes']);
  });

  it('every layer id has metadata exactly once and orders are strictly increasing', () => {
    const all = LAYER_GROUPS.flatMap((g) => g.layers);
    expect(new Set(all).size).toBe(all.length);
    expect(new Set(all)).toEqual(new Set(E.LAYER_IDS));
    const orders = all.map((id) => LAYER_META[id].order);
    for (let i = 1; i < orders.length; i++) expect(orders[i]).toBeGreaterThan(orders[i - 1]);
    expect(LAYER_META.hospitals.group).toBe('FACILITIES');
    expect(LAYER_META.osmBuildings3d.optional).toBe(true);
    expect(LAYER_META.osmBuildings3d.defaultVisible).toBe(false);
    expect(groupOfLayer('roads')).toBe('BASE GEOGRAPHY');
    expect(groupOfLayer('nope')).toBeNull();
    // classification honesty: hazards simulated, population estimated, geography real
    expect(LAYER_META.floodRisk.classification).toBe('SIMULATED');
    expect(LAYER_META.population.classification).toBe('ESTIMATED');
    expect(LAYER_META.coastline.classification).toBe('REAL');
    expect(Object.isFrozen(LAYER_GROUPS)).toBe(true);
  });
});
