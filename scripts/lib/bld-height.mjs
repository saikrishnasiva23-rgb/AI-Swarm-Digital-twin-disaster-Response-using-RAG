/**
 * DATA-BUILD-BUILDINGS — building height model (ARCHITECTURE 5.4). Every constant here is copied verbatim into
 * buildings/index.json.heightModel so a reviewer can audit it.
 *
 * REAL heights (kept as tagged, may exceed the estimate clamp):
 *   heightSource "osm:height": tagged `height` (parsed, plausibility-checked in bld-classify.mjs).
 *   heightSource "osm:levels": building:levels × 3.2 m + roof:levels × 2.4 m + 1.0 m parapet/roof slab.
 *
 * ESTIMATED heights (heightSource "estimated") — deterministic, no Math.random():
 *   u1,u2 = seeded hash of the OSM id ("w123") → two independent uniforms in [0,1) (FNV-1a 32 + murmur3 fmix32,
 *           salts "floors"/"roof").
 *   density band of the footprint centroid: built-up coverage ratio (Σ footprint area / ground area) of the
 *           250 m cell, smoothed 0.5·own cell + 0.5·mean of the 8 neighbours:
 *           dense ≥ 0.38, urban ≥ 0.20, suburban ≥ 0.07, rural otherwise (calibrated on this extract: median
 *           coverage of all footprints 0.32, of the old town (White Town / Tamil quarter) 0.42).
 *   floors = categorical draw (u1) from FLOOR_TABLE[type][size class] then band adjustment, then size caps.
 *           Size classes small < 150 m² ≤ medium < 600 ≤ large < 2 000 ≤ xlarge < 20 000 ≤ huge. "huge" footprints in
 *           this OSM extract are campus/compound outlines or single halls tagged as one building (e.g. an 11 ha
 *           office=educational_institution polygon) → 1–3 floors, no density bonus.
 *   height = floors × storeyM(type) + roofAllowance (0.5 m + 1.0 m·u2), clamped to [3, 45] m, 1 decimal.
 *   High-rise only where tagged: the estimate never exceeds 6 floors (7 for tagged apartments/dormitory blocks).
 */

/** FNV-1a 32-bit + murmur3 finaliser → uint32 */
export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** seeded uniform in [0,1) from an id + salt */
export const hashUnit = (id, salt) => hash32(`${id}|${salt}`) / 4294967296;

export const HEIGHT_MODEL = Object.freeze({
  classification: 'ESTIMATED',
  description: 'Deterministic estimated height for footprints without OSM height/building:levels tags. floors drawn from a per-type, per-size-class table with a seeded hash of the OSM id, adjusted by the local built-up density band; height = floors × storey height + roof/parapet allowance. NOT measured.',
  floorHeightM: 3.2,
  storeyHeightM: { residential: 3.2, commercial: 3.2, public: 3.2, institutional: 3.2, education: 3.2, healthcare: 3.2, other: 3.2,
    industrial: 4.5, religious: 4.5, utility: 3.0, agricultural: 3.5 },
  roofAllowanceM: { min: 0.5, max: 1.5, note: 'parapet / roof slab; uniform by hash u2' },
  clampM: [3, 45],
  maxEstimatedFloors: 6,
  maxEstimatedFloorsApartments: 7,
  taggedLevels: { floorHeightM: 3.2, roofLevelM: 2.4, parapetM: 1.0, note: 'height = levels × 3.2 + roof:levels × 2.4 + 1.0 (heightSource osm:levels, REAL-derived)' },
  hash: 'FNV-1a 32 + murmur3 fmix32 of "<id>|floors" (u1) and "<id>|roof" (u2), divided by 2^32',
  density: {
    cellM: 250,
    measure: 'coverage ratio = Σ footprint area of buildings whose centroid is in the cell / cell ground area; smoothed 0.5·own + 0.5·mean(8 neighbours)',
    bands: { dense: 0.38, urban: 0.20, suburban: 0.07, rural: 0 },
    calibration: 'median coverage over all footprints 0.32; old town (79.824–79.836 E, 11.925–11.942 N) median 0.42',
  },
  sizeClassesM2: { small: 150, medium: 600, large: 2000, xlarge: 20000, note: 'small < 150 ≤ medium < 600 ≤ large < 2000 ≤ xlarge < 20000 ≤ huge' },
  hugeFootprint: { minM2: 20000, floors: { 1: 0.5, 2: 0.4, 3: 0.1 }, note: 'campus/compound outlines or single halls mapped as one building; same table for every type, no density-band adjustment' },
  floorTable: {
    residential: {
      small: { 1: 0.45, 2: 0.45, 3: 0.10 }, medium: { 1: 0.25, 2: 0.50, 3: 0.25 },
      large: { 2: 0.40, 3: 0.40, 4: 0.20 }, xlarge: { 2: 0.30, 3: 0.40, 4: 0.30 },
    },
    apartments: {
      small: { 2: 0.30, 3: 0.50, 4: 0.20 }, medium: { 3: 0.40, 4: 0.40, 5: 0.20 },
      large: { 3: 0.30, 4: 0.40, 5: 0.30 }, xlarge: { 4: 0.40, 5: 0.40, 6: 0.20 },
    },
    commercial: {
      small: { 1: 0.30, 2: 0.50, 3: 0.20 }, medium: { 2: 0.40, 3: 0.45, 4: 0.15 },
      large: { 3: 0.50, 4: 0.35, 5: 0.15 }, xlarge: { 3: 0.35, 4: 0.40, 5: 0.15, 6: 0.10 },
    },
    civic: {
      small: { 1: 0.50, 2: 0.40, 3: 0.10 }, medium: { 2: 0.45, 3: 0.45, 4: 0.10 },
      large: { 3: 0.50, 4: 0.35, 5: 0.15 }, xlarge: { 3: 0.30, 4: 0.30, 5: 0.25, 6: 0.15 },
    },
    industrial: { small: { 1: 0.90, 2: 0.10 }, medium: { 1: 0.75, 2: 0.25 }, large: { 1: 0.70, 2: 0.30 }, xlarge: { 1: 0.65, 2: 0.35 } },
    religious: { small: { 1: 0.80, 2: 0.20 }, medium: { 1: 0.60, 2: 0.30, 3: 0.10 }, large: { 1: 0.50, 2: 0.35, 3: 0.15 }, xlarge: { 1: 0.40, 2: 0.40, 3: 0.20 } },
    utility: { small: { 1: 1.0 }, medium: { 1: 0.90, 2: 0.10 }, large: { 1: 0.80, 2: 0.20 }, xlarge: { 1: 0.80, 2: 0.20 } },
    agricultural: { small: { 1: 1.0 }, medium: { 1: 1.0 }, large: { 1: 1.0 }, xlarge: { 1: 1.0 } },
    other: {
      small: { 1: 0.50, 2: 0.40, 3: 0.10 }, medium: { 1: 0.30, 2: 0.45, 3: 0.25 },
      large: { 1: 0.30, 2: 0.40, 3: 0.30 }, xlarge: { 1: 0.30, 2: 0.40, 3: 0.30 },
    },
  },
  typeToTable: { residential: 'residential (apartments when building=apartments|dormitory|flats)', commercial: 'commercial',
    public: 'civic', institutional: 'civic', education: 'civic', healthcare: 'civic', industrial: 'industrial',
    religious: 'religious', utility: 'utility', agricultural: 'agricultural', other: 'other' },
  bandAdjustment: {
    note: 'applied to residential/apartments/commercial/civic/other tables only',
    dense: '+1 floor when u1 ≥ 0.45 (old-town 2–3 storey fabric), minimum 2 floors',
    urban: '+1 floor when u1 ≥ 0.80',
    suburban: 'none',
    rural: '−1 floor when u1 < 0.50 (minimum 1)',
  },
  sizeCaps: { under30m2: 'max 1 floor (huts, kiosks, sheds)', under60m2: 'max 2 floors' },
});

const TYPE_TABLE = { residential: 'residential', commercial: 'commercial', public: 'civic', institutional: 'civic',
  education: 'civic', healthcare: 'civic', industrial: 'industrial', religious: 'religious', utility: 'utility',
  agricultural: 'agricultural', other: 'other' };
const BAND_ADJUSTED = new Set(['residential', 'apartments', 'commercial', 'civic', 'other']);
const APARTMENT_TAGS = new Set(['apartments', 'dormitory', 'flats']);

/** density band name of a coverage ratio */
export function densityBand(coverage) {
  const b = HEIGHT_MODEL.density.bands;
  if (coverage >= b.dense) return 'dense';
  if (coverage >= b.urban) return 'urban';
  if (coverage >= b.suburban) return 'suburban';
  return 'rural';
}

/** size class of a footprint area */
export function sizeClass(areaM2) {
  const s = HEIGHT_MODEL.sizeClassesM2;
  if (areaM2 < s.small) return 'small';
  if (areaM2 < s.medium) return 'medium';
  if (areaM2 < s.large) return 'large';
  if (areaM2 < s.xlarge) return 'xlarge';
  return 'huge';
}

/** categorical draw from a {floors: p} table with uniform u */
export function draw(table, u) {
  const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
  let acc = 0;
  for (const k of keys) {
    acc += table[k];
    if (u < acc) return k;
  }
  return keys[keys.length - 1];
}

/**
 * Estimated floors + height for one footprint.
 * @param {{id:string, type:string, areaM2:number, coverage:number, osmBuilding:string|null}} b
 * @returns {{floors:number, height:number, band:string, table:string}}
 */
export function estimateHeight({ id, type, areaM2, coverage, osmBuilding }) {
  const u1 = hashUnit(id, 'floors');
  const u2 = hashUnit(id, 'roof');
  const band = densityBand(coverage);
  let table = TYPE_TABLE[type] || 'other';
  const isApt = type === 'residential' && osmBuilding && APARTMENT_TAGS.has(String(osmBuilding).toLowerCase());
  if (isApt) table = 'apartments';
  const sc = sizeClass(areaM2);
  let floors = draw(sc === 'huge' ? HEIGHT_MODEL.hugeFootprint.floors : HEIGHT_MODEL.floorTable[table][sc], u1);
  if (BAND_ADJUSTED.has(table) && sc !== 'huge') {
    if (band === 'dense') {
      if (u1 >= 0.45) floors += 1;
      floors = Math.max(2, floors);
    } else if (band === 'urban') {
      if (u1 >= 0.8) floors += 1;
    } else if (band === 'rural') {
      if (u1 < 0.5) floors -= 1;
    }
  }
  if (areaM2 < 30) floors = Math.min(floors, 1);
  else if (areaM2 < 60) floors = Math.min(floors, 2);
  floors = Math.max(1, Math.min(floors, isApt ? HEIGHT_MODEL.maxEstimatedFloorsApartments : HEIGHT_MODEL.maxEstimatedFloors));
  const storey = HEIGHT_MODEL.storeyHeightM[type] || HEIGHT_MODEL.floorHeightM;
  const roof = HEIGHT_MODEL.roofAllowanceM.min + (HEIGHT_MODEL.roofAllowanceM.max - HEIGHT_MODEL.roofAllowanceM.min) * u2;
  const [lo, hi] = HEIGHT_MODEL.clampM;
  const height = Math.round(Math.min(hi, Math.max(lo, floors * storey + roof)) * 10) / 10;
  return { floors, height, band, table };
}

/**
 * Height from tagged levels (REAL-derived).
 * @param {number} levels
 * @param {number|null} roofLevels
 */
export function heightFromLevels(levels, roofLevels) {
  const t = HEIGHT_MODEL.taggedLevels;
  return Math.round((levels * t.floorHeightM + (roofLevels || 0) * t.roofLevelM + t.parapetM) * 10) / 10;
}

/**
 * Coverage-ratio density grid (250 m cells) over a bbox, from footprint centroids + areas.
 * @param {{west:number,south:number,east:number,north:number}} bbox
 * @param {Array<{lon:number,lat:number,areaM2:number}>} items
 * @returns {{coverageAt:(lon:number,lat:number)=>number, cols:number, rows:number}}
 */
export function buildDensityGrid(bbox, items) {
  const cellM = HEIGHT_MODEL.density.cellM;
  const latC = (bbox.south + bbox.north) / 2;
  const dLat = cellM / 110574;
  const dLon = cellM / (111320 * Math.cos((latC * Math.PI) / 180));
  const cols = Math.ceil((bbox.east - bbox.west) / dLon);
  const rows = Math.ceil((bbox.north - bbox.south) / dLat);
  const sum = new Float64Array(cols * rows);
  const cellOf = (lon, lat) => {
    const c = Math.floor((lon - bbox.west) / dLon);
    const r = Math.floor((lat - bbox.south) / dLat);
    return c >= 0 && r >= 0 && c < cols && r < rows ? r * cols + c : -1;
  };
  for (const it of items) {
    const k = cellOf(it.lon, it.lat);
    if (k >= 0) sum[k] += it.areaM2;
  }
  const area = cellM * cellM;
  const cov = new Float64Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let s = 0;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          s += sum[rr * cols + cc];
          n++;
        }
      }
      const own = sum[r * cols + c] / area;
      cov[r * cols + c] = 0.5 * own + 0.5 * (n ? s / n / area : own);
    }
  }
  return {
    cols, rows,
    coverageAt(lon, lat) {
      const k = cellOf(lon, lat);
      return k >= 0 ? cov[k] : 0;
    },
  };
}
