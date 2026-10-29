/**
 * scripts/lib/fin-schemas.mjs — the data contract of docs/ARCHITECTURE.md section 5 (+ 4, 21.2, 24) written down as
 * checkable tables for scripts/verify-data.mjs (role DATA-FINALIZE). Pure data + tiny predicate helpers.
 *
 * Property spec: { t, nullable, enum, re, min, max, int, optional }
 *   t ∈ 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ring' | 'lonlat' | 'any'
 *   nullable: null is allowed; optional: the key may be absent (default: every listed key is REQUIRED).
 * `nonReal` lists the properties the CONTRACT marks as not REAL: 'E' (ESTIMATED), 'D' (derived from real geometry:
 * the manifest must state REAL-derived or ESTIMATED) or 'RE' (REAL when tagged, else ESTIMATED: the manifest must
 * mention ESTIMATED or give a per-feature rule).
 */

/** Spec helpers. */
const S = (t, o = {}) => ({ t, ...o });
const str = (o) => S('string', o);
const strN = (o) => S('string', { nullable: true, ...o });
const num = (o) => S('number', o);
const numN = (o) => S('number', { nullable: true, ...o });
const int = (o) => S('number', { int: true, ...o });
const bool = (o) => S('boolean', o);
const boolN = (o) => S('boolean', { nullable: true, ...o });
const en = (values, o) => S('string', { enum: values, ...o });
const enN = (values, o) => S('string', { enum: values, nullable: true, ...o });

/** ARCHITECTURE 5 dataset ids (exact). */
export const REQUIRED_IDS = Object.freeze(['roads', 'roadgraph', 'intersections', 'buildings', 'hospitals', 'shelters',
  'facilities', 'landmarks', 'coastline', 'sea', 'waterBodies', 'waterways', 'boundaries', 'landuse', 'urbanExtent', 'dem']);

/** Default file of each dataset (used when the manifest is missing, and to check the manifest points at it). */
export const DEFAULT_FILES = Object.freeze({
  roads: 'roads.geojson', roadgraph: 'roadgraph.json', intersections: 'intersections.geojson',
  buildings: 'buildings/index.json', hospitals: 'hospitals.geojson', shelters: 'shelters.geojson',
  facilities: 'facilities.geojson', landmarks: 'landmarks.geojson', coastline: 'coastline.geojson', sea: 'sea.geojson',
  waterBodies: 'waterBodies.geojson', waterways: 'waterways.geojson', boundaries: 'boundaries.geojson',
  landuse: 'landuse.geojson', urbanExtent: 'urbanExtent.geojson', dem: 'terrain/dem.json',
  emergency_facilities: 'emergency_facilities.geojson',
});

/** Who produces what (for violation reports). */
export const OWNERS = Object.freeze({
  roads: 'DATA-BUILD-GEO (scripts/build-roads.mjs)', roadgraph: 'DATA-BUILD-GEO (scripts/build-roads.mjs)',
  intersections: 'DATA-BUILD-GEO (scripts/build-roads.mjs)',
  buildings: 'DATA-BUILD-BUILDINGS (scripts/build-buildings.mjs)',
  population: 'DATA-BUILD-BUILDINGS (scripts/build-buildings.mjs / build-population.mjs)',
  hospitals: 'DATA-BUILD-POI (scripts/build-pois.mjs)', shelters: 'DATA-BUILD-POI (scripts/build-pois.mjs)',
  facilities: 'DATA-BUILD-POI (scripts/build-pois.mjs)', landmarks: 'DATA-BUILD-POI (scripts/build-pois.mjs)',
  hospital_state: 'DATA-BUILD-POI (scripts/build-pois.mjs)',
  coastline: 'DATA-BUILD-GEO (scripts/build-geography.mjs)', sea: 'DATA-BUILD-GEO (scripts/build-geography.mjs)',
  waterBodies: 'DATA-BUILD-GEO (scripts/build-geography.mjs)', waterways: 'DATA-BUILD-GEO (scripts/build-geography.mjs)',
  boundaries: 'DATA-BUILD-GEO (scripts/build-geography.mjs)', landuse: 'DATA-BUILD-GEO (scripts/build-geography.mjs)',
  urbanExtent: 'DATA-BUILD-GEO (scripts/build-geography.mjs)',
  dem: 'DATA-DEM (scripts/build-dem.mjs)', surface: 'DATA-BUILD-GEO (scripts/build-rasters.mjs)',
  landcover: 'DATA-BUILD-GEO (scripts/build-rasters.mjs)',
  emergency_facilities: 'lead (scripts/build-emergency-facilities.mjs)',
  manifest: 'DATA-FINALIZE (scripts/finalize-data.mjs)',
});

/** ARCHITECTURE 4 — required hospitals (lat/lon; JIPMER = centre of its 11.951–11.954 / 79.798–79.801 box). */
export const REQUIRED_HOSPITALS = Object.freeze([
  { key: 'jipmer', name: 'JIPMER', lat: 11.9525, lon: 79.7995 },
  { key: 'igggh', name: 'Indira Gandhi Govt General Hospital', lat: 11.9319, lon: 79.8325 },
  { key: 'igmcri', name: 'IGMCRI', lat: 11.9404, lon: 79.7962 },
  { key: 'rggwch', name: 'Rajiv Gandhi Govt Women & Children Hospital', lat: 11.9377, lon: 79.8069 },
  { key: 'pims', name: 'PIMS (Kalapet)', lat: 12.047, lon: 79.8556 },
  { key: 'svmch', name: 'Sri Venkateshwaraa Medical College Hospital', lat: 11.9036, lon: 79.7006 },
  { key: 'smvmch', name: 'Sri Manakula Vinayagar Medical College & Hospital', lat: 11.9213, lon: 79.6282 },
]);
export const HOSPITAL_TOLERANCE_M = 600;

/** Point tests on the surface mask / DEM / sea polygon (independent of the build's own point checks). */
export const SEA_POINTS = Object.freeze([
  { name: 'Bay of Bengal off Puducherry town', lon: 79.9, lat: 11.93 },
  { name: 'Bay of Bengal off Kalapet', lon: 79.91, lat: 12.05 },
  { name: 'Bay of Bengal off Pooranankuppam', lon: 79.9, lat: 11.82 },
  { name: 'Bay of Bengal off Auroville', lon: 79.915, lat: 11.99 },
]);
export const LAND_POINTS = Object.freeze([
  { name: 'study centre', lon: 79.8083, lat: 11.9416 },
  { name: 'JIPMER', lon: 79.7995, lat: 11.9525 },
  { name: 'IGMCRI', lon: 79.7962, lat: 11.9404 },
  { name: 'inland west (79.63E 11.92N)', lon: 79.63, lat: 11.92 },
  { name: 'Sri Venkateshwaraa MC (Ariyur)', lon: 79.7006, lat: 11.9036 },
  { name: 'Sri Manakula Vinayagar MC', lon: 79.6282, lat: 11.9213 },
  { name: 'Matrimandir (Auroville)', lon: 79.8106, lat: 12.0069 },
]);
export const INLAND_WATER_POINTS = Object.freeze([
  { name: 'Ousteri (Oussudu) lake', lon: 79.75, lat: 11.957 },
]);

const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'local', 'service'];
export const ROAD_CLASS_TIER = Object.freeze({ motorway: 1, trunk: 1, primary: 2, secondary: 3, tertiary: 4, local: 5, service: 5 });
export const ROAD_DEFAULT_SPEED = Object.freeze({ motorway: 80, trunk: 60, primary: 50, secondary: 40, tertiary: 35, local: 25, service: 15 });

const BUILDING_TYPES = ['residential', 'commercial', 'industrial', 'public', 'institutional', 'religious', 'education',
  'healthcare', 'utility', 'agricultural', 'other'];

/** 5.5 common facility properties. */
const COMMON_FACILITY = {
  id: str(), osmId: str({ re: /^[nwr]\d+$/ }), name: strN(), nameLocal: strN(),
  locationSource: en(['osm-node', 'osm-way-centroid', 'osm-relation-centroid']),
  footprint: S('ring', { nullable: true }), footprintAreaM2: num({ min: 0 }),
  address: strN(), phone: strN(), website: strN(),
};

/**
 * Per-dataset schema. geom = allowed geometry types; props = property specs; nonReal = contract non-REAL fields;
 * idRe = feature id pattern.
 */
export const SCHEMAS = Object.freeze({
  roads: {
    geom: ['LineString'], idRe: /^w\d+:\d+$/,
    props: {
      id: str(), wayId: int({ min: 1 }), name: strN(), ref: strN(), highway: str(), roadClass: en(ROAD_CLASSES),
      tier: int({ min: 1, max: 5 }), oneway: int({ enum: [0, 1] }), bridge: bool(), tunnel: bool(), layer: int(),
      lanes: numN(), maxspeedKph: numN(), surface: strN(), speedKph: num({ min: 1 }), lengthM: num({ min: 0 }),
      fromNode: str({ re: /^\d+$/ }), toNode: str({ re: /^\d+$/ }), coastal: bool(), corridor: strN(),
    },
    nonReal: { speedKph: 'E', lengthM: 'D', coastal: 'D', corridor: 'D' },
  },
  intersections: {
    geom: ['Point'], idRe: /^\d+$/,
    props: { id: str(), degree: int({ min: 1 }), signals: bool(), nodeIdx: int({ min: 0 }), name: strN(), maxTier: int({ min: 1, max: 5 }) },
    nonReal: {},
  },
  buildings: {
    geom: ['Polygon'], idRe: /^[wr]\d+$/,
    props: {
      id: str(), type: en(BUILDING_TYPES), typeSource: en(['osm:building', 'osm:amenity', 'inferred']), osmBuilding: strN(),
      name: strN(), levels: numN({ min: 0 }), height: num({ min: 0 }), heightSource: en(['osm:height', 'osm:levels', 'estimated']),
      areaM2: num({ min: 0 }), centroid: S('lonlat'), orientationDeg: num({ min: 0, max: 180 }), popEst: num({ min: 0 }),
      facilityId: strN(),
    },
    nonReal: { type: 'RE', height: 'RE', areaM2: 'D', centroid: 'D', orientationDeg: 'D', popEst: 'E' },
  },
  hospitals: {
    geom: ['Point'], idRe: /^H-[nwr]\d+$/,
    props: {
      ...COMMON_FACILITY, name: str({ minLength: 1 }),
      category: en(['hospital', 'medical_facility']),
      facilityType: en(['general_hospital', 'medical_college_hospital', 'specialty_hospital', 'women_children_hospital',
        'maternity_home', 'nursing_home', 'eye_hospital', 'dental_hospital', 'phc', 'chc', 'sub_centre', 'esi', 'clinic',
        'doctors', 'other']),
      ownership: en(['government', 'private', 'medical_college', 'public_sector', 'other', 'unknown']),
      isMedicalCollege: bool(), colorClass: en(['government', 'private', 'medicalCollege', 'other']),
      classificationBasis: str(), latitude: num(), longitude: num(), area: strN(),
      region: en(['Puducherry (UT)', 'Tamil Nadu — surrounding response area']), status: str(), emergencyAccess: str(),
      specialties: S('array'), source: str(), osmIdsMerged: S('array'),
      tier: en(['major', 'secondary', 'local', 'clinic']),
      curatedKey: enN(['jipmer', 'igggh', 'igmcri', 'rggwch', 'pims', 'svmch', 'smvmch']),
      shortName: strN(), operator: strN(), emergency: strN(), osmBeds: numN(), healthcareSpeciality: strN(),
    },
    nonReal: {},
  },
  shelters: {
    geom: ['Point'], idRe: /^S-[nwr]\d+$/,
    props: {
      ...COMMON_FACILITY,
      kind: en(['school', 'college', 'community_centre', 'place_of_worship', 'townhall', 'stadium', 'shelter',
        'assembly_point', 'government']),
      osmTags: S('object'), designation: en(['osm-shelter', 'osm-assembly-point', 'candidate']),
      capacityEst: int({ min: 1, max: 5000 }), capacityBasis: str(), elevM: num(),
    },
    nonReal: { capacityEst: 'E', elevM: 'E' },
  },
  facilities: {
    geom: ['Point'], idRe: /^F-[nwr]\d+$/,
    props: {
      ...COMMON_FACILITY,
      kind: en(['fire_station', 'police', 'ambulance_station', 'government_office', 'disaster_management', 'airport',
        'railway_station', 'bus_station', 'port', 'helipad', 'lighthouse', 'power_substation', 'water_works', 'telecom', 'fuel']),
    },
    nonReal: {},
  },
  landmarks: {
    geom: ['Point'], idRe: /^L-[nwr]\d+$/,
    props: {
      ...COMMON_FACILITY,
      kind: en(['monument', 'temple', 'church', 'mosque', 'museum', 'beach', 'park', 'heritage', 'viewpoint', 'market', 'institution']),
      wikidata: strN(), wikipedia: strN(),
    },
    nonReal: {},
  },
  coastline: { geom: ['LineString', 'MultiLineString'], props: { id: str() }, nonReal: {} },
  sea: { geom: ['Polygon', 'MultiPolygon'], props: { id: str() }, nonReal: {} },
  waterBodies: {
    geom: ['Polygon', 'MultiPolygon'],
    props: {
      id: str(), kind: en(['lake', 'lagoon', 'pond', 'reservoir', 'river', 'canal', 'wetland', 'tank']), name: strN(),
      permanent: bool(),
    },
    nonReal: {},
  },
  waterways: {
    geom: ['LineString', 'MultiLineString'],
    props: { id: str(), kind: en(['river', 'canal', 'stream', 'drain']), name: strN(), tidal: boolN() },
    nonReal: {},
  },
  boundaries: {
    geom: ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'],
    props: { id: str(), adminLevel: int({ min: 1, max: 12 }), name: str(), enclave: strN() },
    nonReal: {},
  },
  landuse: {
    geom: ['Polygon', 'MultiPolygon'],
    props: {
      id: str(),
      class: en(['residential', 'commercial', 'industrial', 'institutional', 'retail', 'farmland', 'forest', 'recreation',
        'cemetery', 'military', 'other']),
    },
    nonReal: {},
  },
  urbanExtent: { geom: ['Polygon', 'MultiPolygon'], props: { id: str(), name: strN({ optional: true }) }, nonReal: {} },
  emergency_facilities: {
    geom: ['Point'],
    props: {
      id: str(), name: str({ minLength: 1 }), category: en(['hospital', 'fire', 'rescue', 'shelter']), latitude: num(),
      longitude: num(), source: str(), sources: S('array'), locationPrecision: en(['exact', 'building', 'locality']),
      osmIds: S('array'),
    },
    nonReal: {},
  },
});

/** roadgraph.json flat-array fields and their contract classes. */
export const ROADGRAPH = Object.freeze({
  nodes: ['id', 'lon', 'lat', 'elev'],
  edges: ['id', 'from', 'to', 'lengthM', 'speedKph', 'tier', 'oneway', 'bridge'],
  nonReal: { 'nodes.elev': 'E', 'edges.speedKph': 'E', 'edges.lengthM': 'D' },
});

/** Property names that always denote a non-REAL value unless prefixed by "osm" (estimate / model / derived sample). */
export const NON_REAL_NAME_RE = /(Est|Estimate|Estimated)$|^elev(M)?$|Score$|^capacity$|^popEst$/;

/** Landmarks the contract names as must-haves "if OSM has them" (5.5) — keys as written by the POI build. */
export const MUST_HAVE_LANDMARKS = Object.freeze(['raj-nivas', 'rock-beach-promenade', 'gandhi-statue',
  'sacred-heart-basilica', 'manakula-vinayagar-temple', 'sri-aurobindo-ashram', 'botanical-garden',
  'auroville-matrimandir', 'paradise-beach', 'chunnambar', 'bharathi-park', 'puducherry-lighthouse']);

/** Legal fieldClassification value: one or more classes, optional "-derived", "|"-separated. */
export const FIELD_CLASS_RE = /^(REAL|ESTIMATED|SIMULATED|CONFIGURED)(-derived)?(\s*\|\s*(REAL|ESTIMATED|SIMULATED|CONFIGURED)(-derived)?)*$/;

/**
 * Check a value against a spec; returns an error string or null.
 * @param {*} v
 * @param {object} spec
 */
export function checkSpec(v, spec) {
  if (v === null) return spec.nullable ? null : 'null not allowed';
  if (v === undefined) return 'missing';
  switch (spec.t) {
    case 'string':
      if (typeof v !== 'string') return `expected string, got ${typeof v}`;
      if (spec.minLength && v.trim().length < spec.minLength) return 'empty string';
      if (spec.re && !spec.re.test(v)) return `"${v}" does not match ${spec.re}`;
      break;
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return `expected finite number, got ${JSON.stringify(v)}`;
      if (spec.int && !Number.isInteger(v)) return `expected integer, got ${v}`;
      if (spec.min !== undefined && v < spec.min) return `${v} < ${spec.min}`;
      if (spec.max !== undefined && v > spec.max) return `${v} > ${spec.max}`;
      break;
    case 'boolean':
      if (typeof v !== 'boolean') return `expected boolean, got ${JSON.stringify(v)}`;
      break;
    case 'array':
      if (!Array.isArray(v)) return `expected array, got ${typeof v}`;
      break;
    case 'object':
      if (!v || typeof v !== 'object' || Array.isArray(v)) return 'expected object';
      break;
    case 'lonlat':
      if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return 'expected [lon,lat]';
      break;
    case 'ring':
      if (!Array.isArray(v) || v.length < 4) return 'expected closed ring of >= 4 positions';
      if (!v.every((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return 'ring has invalid positions';
      if (v[0][0] !== v[v.length - 1][0] || v[0][1] !== v[v.length - 1][1]) return 'ring is not closed';
      break;
    default:
      break;
  }
  if (spec.enum && !spec.enum.includes(v)) return `${JSON.stringify(v)} not in [${spec.enum.join('|')}]`;
  return null;
}
