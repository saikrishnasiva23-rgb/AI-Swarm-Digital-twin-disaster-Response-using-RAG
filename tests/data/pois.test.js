// POI datasets of the Puducherry Digital Twin (DATA-BUILD-POI): hospitals (COMPLETE medical-facility dataset,
// ARCHITECTURE §21.2/§21.3), shelters / facilities / landmarks (§5.5), hospital_state.json (§21.2 / §5.8) and the
// manifest fragment. Runs against the REAL baked data in public/ (and the raw OSM cache in data-raw/ for the
// medical accounting test; that block is skipped on a checkout without data-raw/).
//   npx vitest run tests/data/pois.test.js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { nameMatch } from '../../scripts/lib/poi-names.mjs';
import { hashUnit as rngHashUnit } from '../../src/core/rng.js';

const ROOT = path.resolve('.');
const P = (...p) => path.join(ROOT, ...p);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const GEO = (f) => P('public', 'geographic_data', f);
const FILES = {
  hospitals: GEO('hospitals.geojson'),
  shelters: GEO('shelters.geojson'),
  facilities: GEO('facilities.geojson'),
  landmarks: GEO('landmarks.geojson'),
  state: P('public', 'simulation_config', 'hospital_state.json'),
  fragment: P('data-raw', 'parts', 'build-pois.json'),
  exclusions: P('data-raw', 'reports', 'medical_exclusions.json'),
  summary: P('data-raw', 'reports', 'medical_dataset_summary.json'),
  manifest: P('data-raw', 'fetch-manifest.json'),
  curated: P('scripts', 'config', 'hospital_ownership_curated.json'),
};
const hasData = ['hospitals', 'shelters', 'facilities', 'landmarks', 'state'].every((k) => fs.existsSync(FILES[k]));
const hasReports = ['fragment', 'exclusions', 'summary'].every((k) => fs.existsSync(FILES[k]));
const hasRaw = fs.existsSync(FILES.manifest);

const region = readJson(P('config', 'region.json'));
const SIM = region.regions.sim;
const CORE = region.regions.core;
const load = (k) => (hasData ? readJson(FILES[k]) : { features: [] });
const DS = { hospitals: load('hospitals'), shelters: load('shelters'), facilities: load('facilities'), landmarks: load('landmarks') };
const H = DS.hospitals.features.map((f) => f.properties);

// ---------- independent helpers (not the build's own code)
const DEG = Math.PI / 180;
function haversineM(lon1, lat1, lon2, lat2) {
  const a = Math.sin(((lat2 - lat1) * DEG) / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(((lon2 - lon1) * DEG) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
}
const inBox = (lon, lat, b) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const pointInPolygon = (lon, lat, rings) => rings.reduce((ins, r) => (pointInRing(lon, lat, r) ? !ins : ins), false);
const sixDecimals = (v) => Math.abs(v * 1e6 - Math.round(v * 1e6)) < 1e-6;

/** ARCHITECTURE §4 positions of the seven required hospitals (tolerance 600 m) and their OSM source ids. */
const REQUIRED = {
  jipmer: { lat: 11.9525, lon: 79.7995, colour: 'government', ids: ['r16127659', 'n6908065227'] },
  igggh: { lat: 11.9319, lon: 79.8325, colour: 'government', ids: ['w334271509', 'w298331991'] },
  igmcri: { lat: 11.9404, lon: 79.7962, colour: 'government', ids: ['n1397071045'] },
  rggwch: { lat: 11.9377, lon: 79.8069, colour: 'government', ids: ['w332629251'] },
  pims: { lat: 12.047, lon: 79.8556, colour: 'medicalCollege', ids: ['w464766467'] },
  svmch: { lat: 11.9036, lon: 79.7006, colour: 'medicalCollege', ids: ['n6908083730'] },
  smvmch: { lat: 11.9213, lon: 79.6282, colour: 'medicalCollege', ids: ['n1841354844'] },
};
const APPROX_BEDS = { jipmer: 2000, igggh: 1100, igmcri: 800, rggwch: 280, pims: 1000, svmch: 800, smvmch: 1050 };

const FACILITY_TYPES = ['general_hospital', 'medical_college_hospital', 'specialty_hospital', 'women_children_hospital', 'maternity_home', 'nursing_home', 'eye_hospital', 'dental_hospital', 'phc', 'chc', 'sub_centre', 'esi', 'clinic', 'doctors', 'other'];
const OWNERSHIP = ['government', 'private', 'medical_college', 'public_sector', 'other', 'unknown'];
const COLOR_CLASSES = ['government', 'private', 'medicalCollege', 'other'];
const REGIONS = ['Puducherry (UT)', 'Tamil Nadu — surrounding response area'];
const EXCLUSION_CODES = ['veterinary', 'pharmacy', 'spa_wellness_beauty', 'hearing_aid_optical_shop', 'diagnostic_only', 'not_a_medical_facility', 'unnamed_unidentifiable'];
const SHELTER_KINDS = ['school', 'college', 'community_centre', 'place_of_worship', 'townhall', 'stadium', 'shelter', 'assembly_point', 'government'];
const FACILITY_KINDS = ['fire_station', 'police', 'ambulance_station', 'government_office', 'disaster_management', 'airport', 'railway_station', 'bus_station', 'port', 'helipad', 'lighthouse', 'power_substation', 'water_works', 'telecom', 'fuel'];
const LANDMARK_KINDS = ['monument', 'temple', 'church', 'mosque', 'museum', 'beach', 'park', 'heritage', 'viewpoint', 'market', 'institution'];
const PREFIX = { hospitals: 'H', shelters: 'S', facilities: 'F', landmarks: 'L' };

function countBy(arr, key) {
  const out = {};
  for (const p of arr) out[p[key]] = (out[p[key]] || 0) + 1;
  return out;
}

describe.skipIf(!hasData)('POI datasets — common contract (§5 / §5.5)', () => {
  for (const [name, fc] of Object.entries(DS)) {
    it(`${name}: deterministic ids, Point geometry = latitude/longitude (6 decimals), inside regions.sim, no duplicate ids`, () => {
      expect(fc.type).toBe('FeatureCollection');
      expect(fc.features.length).toBeGreaterThan(0);
      const ids = new Set();
      for (const f of fc.features) {
        const p = f.properties;
        expect(f.id).toBe(p.id);
        expect(p.id).toMatch(new RegExp(`^${PREFIX[name]}-[nwr]\\d+$`));
        expect(p.id).toBe(`${PREFIX[name]}-${p.osmId}`);
        expect(ids.has(p.id)).toBe(false);
        ids.add(p.id);
        expect(f.geometry.type).toBe('Point');
        const [lon, lat] = f.geometry.coordinates;
        expect(lon).toBe(p.longitude);
        expect(lat).toBe(p.latitude);
        expect(sixDecimals(lon) && sixDecimals(lat)).toBe(true);
        expect(inBox(lon, lat, SIM)).toBe(true);
        expect(['osm-node', 'osm-way-centroid', 'osm-relation-centroid']).toContain(p.locationSource);
        expect(p.locationSource).toBe({ n: 'osm-node', w: 'osm-way-centroid', r: 'osm-relation-centroid' }[p.osmId[0]]);
        if (p.footprint) {
          expect(Array.isArray(p.footprint)).toBe(true);
          expect(p.footprint.length).toBeGreaterThanOrEqual(4);
          expect(p.footprint.length).toBeLessThanOrEqual(61); // ≤ 60 vertices + closing point
          expect(p.footprint[0]).toEqual(p.footprint[p.footprint.length - 1]);
        }
      }
    });
  }

  it('way/relation positions are the centroid of their own footprint (inside or on it)', () => {
    let checked = 0;
    for (const fc of Object.values(DS)) {
      for (const f of fc.features) {
        const p = f.properties;
        if (p.osmId[0] === 'n' || !p.footprint || String(p.footprintSource || p.osmId) !== p.osmId) continue;
        const [lon, lat] = f.geometry.coordinates;
        let minD = Infinity;
        for (const v of p.footprint) minD = Math.min(minD, haversineM(lon, lat, v[0], v[1]));
        // area-weighted centroid lies inside convex-ish outlines; allow concave outlines (L/U shapes) a short gap
        expect(pointInRing(lon, lat, p.footprint) || minD < 400).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});

describe.skipIf(!hasData)('hospitals.geojson — COMPLETE medical-facility dataset (§21.2)', () => {
  it('is far more than the seven required hospitals and has the §21.2 fields with valid values', () => {
    expect(H.length).toBeGreaterThan(100);
    for (const p of H) {
      expect(typeof p.name).toBe('string');
      expect(p.name.length).toBeGreaterThan(1);
      expect(['hospital', 'medical_facility']).toContain(p.category);
      expect(FACILITY_TYPES).toContain(p.facilityType);
      expect(OWNERSHIP).toContain(p.ownership);
      expect(typeof p.isMedicalCollege).toBe('boolean');
      expect(COLOR_CLASSES).toContain(p.colorClass);
      expect(p.classificationBasis).toMatch(/^(osm:|name rule: "|curated: |unclassified$)/);
      expect(typeof p.latitude).toBe('number');
      expect(typeof p.longitude).toBe('number');
      expect(p.address === null || (typeof p.address === 'string' && p.address.length > 0)).toBe(true);
      expect(typeof p.area).toBe('string');
      expect(REGIONS).toContain(p.region);
      expect(typeof p.status).toBe('string');
      expect(['open', 'no emergency department', 'unknown']).toContain(p.emergencyAccess);
      expect(Array.isArray(p.specialties)).toBe(true);
      expect(p.source).toBe(`OpenStreetMap (ODbL) ${{ n: 'node', w: 'way', r: 'relation' }[p.osmId[0]]} ${p.osmId.slice(1)}`);
      expect(p.osmIdsMerged[0]).toBe(p.osmId);
      expect(['major', 'secondary', 'local']).toContain(p.tier);
      expect(p.tier === 'major').toBe(!!p.curatedKey);
      if (p.tier !== 'major') expect(p.tier).toBe(p.category === 'hospital' ? 'secondary' : 'local');
      expect(p.osmBeds === null || Number.isInteger(p.osmBeds)).toBe(true);
      if (p.osmIdsMerged.length > 1) expect(p.dedupNote).toMatch(/^Merged \d+ OSM records/);
      else expect(p.dedupNote).toBeNull();
    }
  });

  it('colorClass follows the ownership-first rule of §21.3; unknown ownership is never silently guessed', () => {
    for (const p of H) {
      const expected = p.ownership === 'government' || p.ownership === 'public_sector' ? 'government' : p.isMedicalCollege ? 'medicalCollege' : p.ownership === 'private' ? 'private' : 'other';
      expect(p.colorClass, p.id).toBe(expected);
      if (p.classificationBasis === 'unclassified') expect(['unknown', 'medical_college']).toContain(p.ownership);
      if (p.ownership === 'unknown') expect(p.classificationBasis).toBe('unclassified');
    }
    // every class used by the legend is populated from real data
    const byColour = countBy(H, 'colorClass');
    for (const c of COLOR_CLASSES) expect(byColour[c] || 0).toBeGreaterThan(0);
  });

  it('curated classifications are backed by an entry with a basis note in scripts/config/hospital_ownership_curated.json', () => {
    const curated = readJson(FILES.curated);
    for (const c of curated.entries) {
      expect(typeof c.basis).toBe('string');
      expect(c.basis.length).toBeGreaterThan(30);
      expect(OWNERSHIP).toContain(c.ownership);
    }
    const curatedFeatures = H.filter((p) => p.classificationBasis.startsWith('curated: '));
    expect(curatedFeatures.length).toBeGreaterThanOrEqual(7);
    for (const p of curatedFeatures) expect(p.classificationBasis).toMatch(/\(public information; verify\)/);
  });

  it('the seven required hospitals: tier major, curatedKey, shortName, ≤ 600 m from §4, correct source ids and colour', () => {
    for (const [key, exp] of Object.entries(REQUIRED)) {
      const hits = H.filter((p) => p.curatedKey === key);
      expect(hits.length, key).toBe(1);
      const p = hits[0];
      expect(p.tier).toBe('major');
      expect(p.category).toBe('hospital');
      expect(typeof p.shortName).toBe('string');
      expect(p.shortName.length).toBeGreaterThan(1);
      expect(p.name.length).toBeGreaterThan(p.shortName.length);
      expect(haversineM(p.longitude, p.latitude, exp.lon, exp.lat), key).toBeLessThanOrEqual(600);
      for (const id of exp.ids) expect(p.osmIdsMerged, key).toContain(id);
      expect(p.osmId).toBe(exp.ids[0]);
      expect(p.colorClass, key).toBe(exp.colour);
      expect(p.region).toBe('Puducherry (UT)');
    }
    expect(H.filter((p) => p.tier === 'major').length).toBe(7);
    // JIPMER and IGMCRI are government teaching hospitals: BLUE although they are medical colleges
    const jip = H.find((p) => p.curatedKey === 'jipmer');
    expect(jip.isMedicalCollege).toBe(true);
    expect(jip.ownership).toBe('government');
    for (const k of ['pims', 'svmch', 'smvmch']) expect(H.find((p) => p.curatedKey === k).ownership).toBe('private');
  });

  it('contains no pharmacy / veterinary / spa / optical / lab objects and no emergency-ward entrance as a facility', () => {
    for (const p of H) {
      expect(p.name).not.toMatch(/\b(pharmacy|chemist|veterinary|vet|spa|massage|beauty|optical|hearing aid|anganwadi|anganvadi)\b/i);
      expect(p.name).not.toMatch(/\b(lab|labs|laboratory)\b/i);
    }
  });

  it('no two features for the same physical facility (§21.2 DEDUP) and every OSM id used once', () => {
    const seen = new Map();
    for (const p of H) {
      for (const id of p.osmIdsMerged) {
        expect(seen.has(id), `${id} in ${p.id} and ${seen.get(id)}`).toBe(false);
        seen.set(id, p.id);
      }
    }
    for (let i = 0; i < H.length; i++) {
      for (let j = i + 1; j < H.length; j++) {
        const a = H[i];
        const b = H[j];
        const d = haversineM(a.longitude, a.latitude, b.longitude, b.latitude);
        const m = nameMatch(a.osmName || a.name, b.osmName || b.name);
        if (m === 'equal' || m === 'distinct') expect(d, `${a.id} "${a.name}" vs ${b.id} "${b.name}"`).toBeGreaterThan(250);
        if (m && a.footprint) expect(pointInRing(b.longitude, b.latitude, a.footprint), `${b.id} inside ${a.id}`).toBe(false);
        if (m && b.footprint) expect(pointInRing(a.longitude, a.latitude, b.footprint), `${a.id} inside ${b.id}`).toBe(false);
      }
    }
    // the two duplicate pairs named in §21.2 are merged into one feature each
    expect(H.find((p) => p.osmIdsMerged.includes('n6908065227')).id).toBe('H-r16127659');
    expect(H.find((p) => p.osmIdsMerged.includes('w298331991')).id).toBe('H-w334271509');
  });

  it('region badges are correct on both sides of the UT boundary (sample)', () => {
    const byName = (re) => H.filter((p) => re.test(p.name));
    for (const p of byName(/Vanur|Auroville/)) expect(p.region, p.name).toBe('Tamil Nadu — surrounding response area');
    for (const p of byName(/Villianur|Bahour|Ariyankuppam|Kalapet|Mudaliarpet|Lawspet/)) expect(p.region, p.name).toBe('Puducherry (UT)');
    const byRegion = countBy(H, 'region');
    expect(byRegion['Puducherry (UT)']).toBeGreaterThan(100);
    expect(byRegion['Tamil Nadu — surrounding response area']).toBeGreaterThan(0);
  });
});

describe.skipIf(!hasData || !hasReports)('medical reports — accounting, exclusions, summary', () => {
  const exclusions = hasReports ? readJson(FILES.exclusions) : null;
  const summary = hasReports ? readJson(FILES.summary) : null;

  it('every exclusion has an allowed reason code and a reason text; spas are excluded with the spa reason', () => {
    expect(exclusions.exclusions.length).toBe(exclusions.excludedCount);
    for (const e of exclusions.exclusions) {
      expect(EXCLUSION_CODES).toContain(e.reasonCode);
      expect(typeof e.reason).toBe('string');
      expect(e.reason.length).toBeGreaterThan(10);
      expect(e.osmId).toMatch(/^[nwr]\d+$/);
      if (e.reasonCode === 'unnamed_unidentifiable') expect(e.name).toBeNull();
    }
    const spa = exclusions.exclusions.find((e) => /relax body spa/i.test(e.name || ''));
    expect(spa && spa.reasonCode).toBe('spa_wellness_beauty');
  });

  it('emergency-ward entrances are attached to their parent hospital (emergencyEntrances), not listed as facilities', () => {
    const byId = new Map(H.map((p) => [p.id, p]));
    expect(exclusions.attachedEmergencyEntrances.length).toBeGreaterThan(0);
    for (const e of exclusions.attachedEmergencyEntrances) {
      expect(e.attachedTo).toBeTruthy();
      const host = byId.get(e.attachedTo);
      expect(host).toBeTruthy();
      expect(host.category).toBe('hospital');
      expect(host.emergencyEntrances.map((x) => x.osmId)).toContain(e.osmId);
      expect(H.some((p) => p.osmIdsMerged.includes(e.osmId))).toBe(false);
    }
  });

  it('medical_dataset_summary.json counts equal the counts recomputed from hospitals.geojson', () => {
    expect(summary.accounting.balanced).toBe(true);
    expect(summary.accounting.features).toBe(H.length);
    expect(summary.counts.byColorClass).toEqual(countBy(H, 'colorClass'));
    expect(summary.counts.byOwnership).toEqual(countBy(H, 'ownership'));
    expect(summary.counts.byFacilityType).toEqual(countBy(H, 'facilityType'));
    expect(summary.counts.byRegion).toEqual(countBy(H, 'region'));
    expect(summary.counts.byCategory).toEqual(countBy(H, 'category'));
    const merged = H.reduce((s, p) => s + p.osmIdsMerged.length - 1, 0);
    expect(summary.accounting.mergedIntoOtherFeatures).toBe(merged);
    expect(summary.accounting.excluded).toBe(exclusions.excludedCount);
    expect(summary.accounting.rawElements).toBe(H.length + merged + exclusions.excludedCount);
    const reasons = {};
    for (const e of exclusions.exclusions) reasons[e.reasonCode] = (reasons[e.reasonCode] || 0) + 1;
    expect(Object.fromEntries(Object.entries(summary.exclusionsByReason).map(([k, v]) => [k, v.count]))).toEqual(reasons);
    for (const r of summary.required) expect(r.distanceM).toBeLessThanOrEqual(600);
  });

  it.skipIf(!hasRaw)('every raw human-health element is included, merged or excluded with a reason — exactly once', () => {
    const manifest = readJson(FILES.manifest);
    const seen = new Map();
    for (const f of manifest.datasets.hospitals.files) {
      for (const el of readJson(P('data-raw', f)).elements || []) seen.set(`${el.type[0]}${el.id}`, el);
    }
    const raw = [...seen.keys()];
    expect(raw.length).toBe(summary.accounting.rawElements);
    expect(raw.length).toBeGreaterThanOrEqual(200);
    const where = new Map();
    const put = (id, what) => where.set(id, [...(where.get(id) || []), what]);
    for (const p of H) for (const id of p.osmIdsMerged) put(id, id === p.osmId ? `included ${p.id}` : `merged into ${p.id}`);
    for (const e of exclusions.exclusions) put(e.osmId, `excluded (${e.reasonCode})`);
    for (const id of raw) {
      const w = where.get(id) || [];
      expect(w.length, `${id}: ${w.join(', ') || 'unaccounted'}`).toBe(1);
    }
    // nothing in the outputs that is not a raw element of the medical dataset
    for (const id of where.keys()) expect(seen.has(id), id).toBe(true);
  });
});

describe.skipIf(!hasData)('hospital_state.json — CONFIGURED capacities for the seven required only (§21.2)', () => {
  const state = hasData ? readJson(FILES.state) : null;
  it('is flagged CONFIGURED / illustrative and covers exactly the seven required hospitals', () => {
    expect(state.classification).toBe('CONFIGURED');
    expect(state.note).toMatch(/Illustrative values, not official/);
    const req = H.filter((p) => p.curatedKey);
    expect(Object.keys(state.hospitals).sort()).toEqual(req.map((p) => p.id).sort());
    for (const p of H) if (!p.curatedKey) expect(state.hospitals[p.id]).toBeUndefined();
  });

  it('values are the approximate public figures; ICU 8–12 %; occupancy 55–80 % from the deterministic rng hash', () => {
    for (const p of H.filter((x) => x.curatedKey)) {
      const s = state.hospitals[p.id];
      expect(s.capacityBeds).toBe(APPROX_BEDS[p.curatedKey]);
      expect(s.icuBeds / s.capacityBeds).toBeGreaterThanOrEqual(0.0795);
      expect(s.icuBeds / s.capacityBeds).toBeLessThanOrEqual(0.1205);
      expect(s.baselineOccupancyPct).toBeGreaterThanOrEqual(55);
      expect(s.baselineOccupancyPct).toBeLessThanOrEqual(80);
      expect(s.baselineOccupancyPct).toBe(Math.round(55 + 25 * rngHashUnit(p.id, 'baselineOccupancy')));
      expect(s.emergencyStatus).toBe('ACTIVE');
      expect(s.capacitySource).toMatch(/^CONFIGURED/);
    }
  });
});

describe.skipIf(!hasData)('shelters.geojson — candidates per §5.5', () => {
  const S = DS.shelters.features.map((f) => f.properties);
  it('selects 80–140 shelters, ≥ 60 inside regions.core, spread over the sim region', () => {
    expect(S.length).toBeGreaterThanOrEqual(80);
    expect(S.length).toBeLessThanOrEqual(140);
    expect(S.filter((p) => inBox(p.longitude, p.latitude, CORE)).length).toBeGreaterThanOrEqual(60);
    expect(S.filter((p) => !inBox(p.longitude, p.latitude, CORE)).length).toBeGreaterThan(0);
  });

  it('kinds, designation (never an official claim), capacityEst (ESTIMATED, ≤ 5000, rounded to 10) and elevM', () => {
    for (const p of S) {
      expect(SHELTER_KINDS).toContain(p.kind);
      expect(['osm-shelter', 'osm-assembly-point', 'candidate']).toContain(p.designation);
      if (p.designation === 'osm-shelter') expect(p.osmTags.amenity === 'shelter' || p.osmTags.emergency === 'shelter').toBe(true);
      if (p.designation === 'osm-assembly-point') expect(p.osmTags.emergency).toBe('assembly_point');
      if (p.designation === 'candidate') {
        expect(p.name).toBeTruthy();
        expect(p.designationNote).toMatch(/NOT an officially designated shelter/);
      }
      expect(Number.isInteger(p.capacityEst)).toBe(true);
      expect(p.capacityEst % 10).toBe(0);
      expect(p.capacityEst).toBeGreaterThanOrEqual(0);
      expect(p.capacityEst).toBeLessThanOrEqual(5000);
      expect(p.capacityBasis).toMatch(/Not an official shelter capacity/);
      if (p.capacityEst > 0) expect(p.capacityBasis).toMatch(/^ESTIMATED from footprint/);
      expect(p.elevM).toBeGreaterThan(0.5);
    }
  });

  it('no shelter is in the sea or on inland water (sea.geojson, terrain/surface_mask.bin, waterBodies.geojson)', () => {
    if (fs.existsSync(GEO('sea.geojson'))) {
      for (const f of readJson(GEO('sea.geojson')).features) {
        const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const p of S) for (const rings of polys) expect(pointInPolygon(p.longitude, p.latitude, rings), p.id).toBe(false);
      }
    }
    const maskPath = GEO('terrain/surface_mask.bin');
    if (fs.existsSync(maskPath)) {
      const dem = readJson(GEO('terrain/dem.json'));
      const mask = fs.readFileSync(maskPath);
      expect(mask.length).toBe(dem.cols * dem.rows);
      for (const p of S) {
        const c = Math.floor((p.longitude - dem.bbox.west) / dem.dLon);
        const r = Math.floor((dem.bbox.north - p.latitude) / dem.dLat);
        expect(mask[r * dem.cols + c], `${p.id} surface class`).toBe(0);
      }
    }
    if (fs.existsSync(GEO('waterBodies.geojson'))) {
      for (const f of readJson(GEO('waterBodies.geojson')).features) {
        const g = f.geometry;
        if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
        for (const p of S) for (const rings of polys) expect(pointInPolygon(p.longitude, p.latitude, rings), `${p.id} in water ${f.id}`).toBe(false);
      }
    }
  });

  it.skipIf(!hasRaw)('every OSM amenity=shelter / emergency=assembly_point in the raw data is included or rejected with a reason', () => {
    const manifest = readJson(FILES.manifest);
    const rejected = new Set((readJson(FILES.fragment).report.shelters.rejected || []).map((r) => r.osmId));
    const ids = new Set(S.map((p) => p.osmId));
    let n = 0;
    const seen = new Set();
    for (const f of manifest.datasets.shelters.files) {
      for (const el of readJson(P('data-raw', f)).elements || []) {
        const t = el.tags || {};
        const id = `${el.type[0]}${el.id}`;
        if (seen.has(id) || !(t.amenity === 'shelter' || t.emergency === 'shelter' || t.emergency === 'assembly_point')) continue;
        seen.add(id);
        n++;
        expect(ids.has(id) || rejected.has(id), id).toBe(true);
      }
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe.skipIf(!hasData)('facilities.geojson — emergency & public facilities (§5.5)', () => {
  const F = DS.facilities.features.map((f) => f.properties);
  it('valid kinds; named or significant; real fire / disaster-management objects present; Raj Nivas included', () => {
    for (const p of F) {
      expect(FACILITY_KINDS).toContain(p.kind);
      expect(typeof p.displayName).toBe('string');
      if (p.kind === 'government_office') expect(p.name).toBeTruthy();
      expect(p.verification).toBe('REAL (OSM-tagged)');
    }
    const kinds = countBy(F, 'kind');
    for (const k of ['fire_station', 'police', 'government_office', 'disaster_management', 'airport', 'railway_station', 'bus_station']) expect(kinds[k] || 0, k).toBeGreaterThan(0);
    const fire = F.find((p) => p.osmId === 'n4316621643');
    expect(fire.kind).toBe('fire_station');
    expect(fire.displayName).toBe('Pondicherry Fire Department');
    expect(F.find((p) => p.osmId === 'n5361840018').kind).toBe('disaster_management');
    const raj = F.find((p) => p.subKind === 'governor_residence');
    expect(raj && raj.displayName).toMatch(/Raj Nivas/);
    expect(F.some((p) => /anganwadi|அங்கன்வாடி/i.test(p.name || ''))).toBe(false);
  });

  it('no two same-kind features for the same site (equal names within 250 m)', () => {
    for (let i = 0; i < F.length; i++) {
      for (let j = i + 1; j < F.length; j++) {
        const a = F[i];
        const b = F[j];
        if (a.kind !== b.kind || !a.name || !b.name) continue;
        if (nameMatch(a.name, b.name) === 'equal') expect(haversineM(a.longitude, a.latitude, b.longitude, b.latitude), `${a.id}/${b.id}`).toBeGreaterThan(250);
      }
    }
  });
});

describe.skipIf(!hasData)('landmarks.geojson — named landmarks incl. the §5.5 must-have list', () => {
  const L = DS.landmarks.features.map((f) => f.properties);
  it('valid kinds, all named, no transport stops / paths / tickets / benches', () => {
    for (const p of L) {
      expect(LANDMARK_KINDS).toContain(p.kind);
      expect(p.name).toBeTruthy();
      expect(p.name).not.toMatch(/\bbus stop\b|^path to\b|\bpasses\b|\bbench(es)?\b/i);
    }
  });

  it('all twelve must-have landmarks are found in OSM and flagged (mustHaveKeys)', () => {
    const keys = ['raj-nivas', 'rock-beach-promenade', 'gandhi-statue', 'sacred-heart-basilica', 'manakula-vinayagar-temple', 'sri-aurobindo-ashram', 'botanical-garden', 'auroville-matrimandir', 'paradise-beach', 'chunnambar', 'bharathi-park', 'puducherry-lighthouse'];
    for (const k of keys) expect(L.some((p) => p.mustHaveKeys.includes(k)), k).toBe(true);
    const gandhi = L.find((p) => p.mustHaveKeys.includes('gandhi-statue'));
    expect(haversineM(gandhi.longitude, gandhi.latitude, 79.8358, 11.9325)).toBeLessThan(300); // Beach Road statue
    const raj = L.find((p) => p.mustHaveKeys.includes('raj-nivas'));
    expect(raj.name).toMatch(/Raj Nivas/);
  });

  it('one feature per physical landmark: unique wikidata, no equal names within 300 m, no duplicate OSM ids', () => {
    const wd = new Set();
    const ids = new Set();
    for (const p of L) {
      if (p.wikidata) {
        expect(wd.has(p.wikidata), p.wikidata).toBe(false);
        wd.add(p.wikidata);
      }
      for (const id of p.osmIdsMerged) {
        expect(ids.has(id), id).toBe(false);
        ids.add(id);
      }
    }
    for (let i = 0; i < L.length; i++) {
      for (let j = i + 1; j < L.length; j++) {
        if (nameMatch(L[i].name, L[j].name) !== 'equal') continue;
        expect(haversineM(L[i].longitude, L[i].latitude, L[j].longitude, L[j].latitude), `${L[i].id}/${L[j].id} ${L[i].name}`).toBeGreaterThan(300);
      }
    }
  });
});

describe.skipIf(!hasData || !hasReports)('data-raw/parts/build-pois.json — manifest fragment', () => {
  const frag = hasReports ? readJson(FILES.fragment) : null;
  it('has a manifest entry per dataset with featureCount, bbox and field classifications', () => {
    for (const id of ['hospitals', 'shelters', 'facilities', 'landmarks']) {
      const d = frag.datasets[id];
      expect(d.file).toBe(`${id}.geojson`);
      expect(d.kind).toBe('geojson');
      expect(d.classification).toBe('REAL');
      expect(d.featureCount).toBe(DS[id].features.length);
      expect(d.bbox).toHaveLength(4);
      expect(d.license).toMatch(/ODbL/);
      expect(d.fieldClassificationAll.geometry).toBe('REAL');
      expect(d.fieldClassificationAll.name).toBe('REAL');
      for (const v of Object.values(d.fieldClassification)) expect(['ESTIMATED', 'SIMULATED', 'CONFIGURED']).toContain(v);
    }
    expect(frag.datasets.shelters.fieldClassification.capacityEst).toBe('ESTIMATED');
    expect(frag.datasets.shelters.fieldClassification.elevM).toBe('ESTIMATED');
    expect(frag.datasets.hospitals.fieldClassification.ownership).toBe('ESTIMATED');
    expect(frag.configs.hospital_state.classification).toBe('CONFIGURED');
    expect(frag.configs.hospital_state.entries).toBe(7);
    expect(frag.report.errors).toEqual([]);
  });
});
