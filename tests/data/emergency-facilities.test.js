// The ONE central facility dataset (public/geographic_data/emergency_facilities.geojson): four categories, real records only.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.resolve('public/geographic_data/emergency_facilities.geojson');
const has = fs.existsSync(FILE);
const fc = has ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { features: [] };
const F = fc.features.map((f) => f.properties);
const SIM = { west: 79.6, south: 11.8, east: 79.92, north: 12.08 };

describe.skipIf(!has)('central facility dataset', () => {
  it('contains only the four categories, with every category present', () => {
    const cats = new Set(F.map((p) => p.category));
    expect([...cats].sort()).toEqual(['fire', 'hospital', 'rescue', 'shelter']);
  });

  it('has unique ids, names and valid coordinates inside the coverage area', () => {
    const ids = new Set();
    for (const p of F) {
      expect(p.id).toBeTruthy();
      expect(p.name).toBeTruthy();
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(p.longitude).toBeGreaterThanOrEqual(SIM.west);
      expect(p.longitude).toBeLessThanOrEqual(SIM.east);
      expect(p.latitude).toBeGreaterThanOrEqual(SIM.south);
      expect(p.latitude).toBeLessThanOrEqual(SIM.north);
    }
  });

  it('stores no per-facility colour (colour comes only from the category mapping)', () => {
    for (const p of F) {
      expect(p.color).toBeUndefined();
      expect(p.markerColor).toBeUndefined();
    }
  });

  it('every record is traceable to OpenStreetMap or an official source (nothing invented)', () => {
    for (const p of F) {
      const traced = (Array.isArray(p.osmIds) && p.osmIds.length > 0) || (Array.isArray(p.sources) && p.sources.some((s) => /^https?:/.test(s.url || '')));
      expect(traced).toBe(true);
    }
  });

  it('includes the seven required hospitals and the real fire stations', () => {
    const names = F.filter((p) => p.category === 'hospital').map((p) => p.name).join(' | ');
    for (const re of [/Jawaharlal|JIPMER/, /Government General Hospital/, /Indira Gandhi Medical College/, /Rajiv Gandhi/, /Pondicherry Institute of Medical Sciences/, /Venkateshwaraa/, /Manakula Vinayagar/]) {
      expect(names).toMatch(re);
    }
    expect(F.filter((p) => p.category === 'fire').some((p) => /Fire Department/.test(p.name))).toBe(true);
  });

  it('metadata counts match the features', () => {
    const counts = { hospital: 0, fire: 0, rescue: 0, shelter: 0 };
    for (const p of F) counts[p.category]++;
    expect(fc.metadata.counts).toMatchObject({ ...counts, total: F.length });
  });
});
