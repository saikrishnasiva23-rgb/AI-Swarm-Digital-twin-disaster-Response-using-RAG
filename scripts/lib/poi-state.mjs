/**
 * poi-state.mjs — `public/simulation_config/hospital_state.json` (CONFIGURED seed; ARCHITECTURE §5.8 as
 * superseded by §21.2): approximate public bed figures ONLY for the seven required hospitals. Every other
 * facility gets NO entry, so the UI shows NO DATA — no beds or operational data are invented for them.
 *
 * Values (all CONFIGURED, illustrative, NOT official):
 *   capacityBeds          rounded approximate public figure per institution (APPROX_BEDS below)
 *   icuBeds               capacityBeds × (8 … 12 %), the percentage chosen by a deterministic hash of the id
 *   baselineOccupancyPct  55 … 80 %, deterministic hash of the id
 *   generatorHours        24 | 48 | 72, deterministic hash of the id (illustrative backup-power assumption)
 * The hash is a local copy of the FNV-1a + murmur3-fmix32 hash used by src/core/rng.js (scripts may not import
 * src/), so the same id always yields the same seed values.
 */

/** Approximate public bed figures (rounded) — replace with official data when available. */
export const APPROX_BEDS = { jipmer: 2000, igggh: 1100, igmcri: 800, rggwch: 280, pims: 1000, svmch: 800, smvmch: 1050 };

/** 32-bit hash (FNV-1a + murmur3 fmix32), identical to src/core/rng.js hash32. */
export function hash32(str) {
  const s = String(str);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
/** uniform [0,1) from (str, salt) — same convention as rng.js hashUnit */
export const hashUnit = (str, salt = '') => hash32(`${str}|${salt}`) / 4294967296;

/**
 * @param {object[]} features hospitals.geojson features
 * @param {string} generatedAt ISO time
 */
export function buildHospitalState(features, generatedAt) {
  const hospitals = {};
  for (const f of features) {
    const p = f.properties;
    if (!p.curatedKey) continue;
    const beds = APPROX_BEDS[p.curatedKey];
    if (!beds) throw new Error(`no approximate bed figure for curated hospital ${p.curatedKey}`);
    const icuPct = 8 + 4 * hashUnit(p.id, 'icuPct');
    hospitals[p.id] = {
      name: p.name,
      shortName: p.shortName,
      curatedKey: p.curatedKey,
      capacityBeds: beds,
      icuBeds: Math.round((beds * icuPct) / 100),
      baselineOccupancyPct: Math.round(55 + 25 * hashUnit(p.id, 'baselineOccupancy')),
      generatorHours: [24, 48, 72][Math.floor(hashUnit(p.id, 'generatorHours') * 3)],
      emergencyStatus: 'ACTIVE',
      capacitySource: 'CONFIGURED (approximate public figure, replace with official data)',
      icuSource: `CONFIGURED (illustrative: ${icuPct.toFixed(1)} % of beds, deterministic hash of the id)`,
      occupancySource: 'CONFIGURED (illustrative baseline 55–80 %, deterministic hash of the id)',
      generatorSource: 'CONFIGURED (illustrative backup-power assumption, deterministic hash of the id; not a measurement)',
    };
  }
  return {
    classification: 'CONFIGURED',
    note: 'Illustrative values, not official. Approximate public bed figures for the seven required hospitals only; ICU share, baseline occupancy and generator hours are illustrative seeds chosen by a deterministic hash. Replace with official data.',
    noDataPolicy: 'Hospitals/medical facilities without an entry here have NO capacity or operational data in this build — the UI must show NO DATA. No beds or operational data are invented for them.',
    generatedBy: 'scripts/build-pois.mjs (DATA-BUILD-POI)',
    generatedAt,
    fieldClassification: { capacityBeds: 'CONFIGURED', icuBeds: 'CONFIGURED', baselineOccupancyPct: 'CONFIGURED', generatorHours: 'CONFIGURED', emergencyStatus: 'CONFIGURED' },
    hospitals,
  };
}
