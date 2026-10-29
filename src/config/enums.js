/**
 * Enumerations (FOUNDATION) - exactly ARCHITECTURE section 7.
 *
 * Numeric enums are frozen `{NAME: code}` objects; the matching `*_NAMES` array maps code -> label
 * (`RISK_LEVEL_NAMES[RiskLevel.HIGH] === 'HIGH'`). String enums are frozen `{NAME: 'NAME'}` objects and
 * the matching `*_NAMES` array lists every legal value. Typed arrays in TwinState store the numeric codes.
 *
 * No DOM, no Cesium.
 */

/** Data provenance class of every datum (strings). */
export const Classification = Object.freeze({
  REAL: 'REAL',
  ESTIMATED: 'ESTIMATED',
  SIMULATED: 'SIMULATED',
  CONFIGURED: 'CONFIGURED',
});
/** All classification values. */
export const CLASSIFICATION_NAMES = Object.freeze(['REAL', 'ESTIMATED', 'SIMULATED', 'CONFIGURED']);

/** Risk level codes. Score thresholds: <.2, <.4, <.6, <.8, >=.8 (see {@link toRiskLevel}). */
export const RiskLevel = Object.freeze({ LOW: 0, MODERATE: 1, HIGH: 2, SEVERE: 3, CRITICAL: 4 });
/** code -> label for {@link RiskLevel}. */
export const RISK_LEVEL_NAMES = Object.freeze(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'CRITICAL']);
/** Upper (exclusive) score bounds of LOW..SEVERE; CRITICAL is score >= the last entry. */
export const RISK_THRESHOLDS = Object.freeze([0.2, 0.4, 0.6, 0.8]);

/** Traffic level codes (attached to real road segments). */
export const TrafficLevel = Object.freeze({ LOW: 0, MEDIUM: 1, HIGH: 2, BLOCKED: 3 });
/** code -> label for {@link TrafficLevel}. */
export const TRAFFIC_LEVEL_NAMES = Object.freeze(['LOW', 'MEDIUM', 'HIGH', 'BLOCKED']);

/** Road status codes. */
export const RoadStatus = Object.freeze({ OPEN: 0, RESTRICTED: 1, BLOCKED: 2 });
/** code -> label for {@link RoadStatus}. */
export const ROAD_STATUS_NAMES = Object.freeze(['OPEN', 'RESTRICTED', 'BLOCKED']);

/** Why a road is restricted/blocked. */
export const RoadCause = Object.freeze({
  NONE: 0, FLOOD: 1, TSUNAMI: 2, QUAKE_DAMAGE: 3, LANDSLIDE: 4, WIND_DEBRIS: 5, MANUAL: 6, EXTERNAL: 7,
});
/** code -> label for {@link RoadCause}. */
export const ROAD_CAUSE_NAMES = Object.freeze([
  'NONE', 'FLOOD', 'TSUNAMI', 'QUAKE_DAMAGE', 'LANDSLIDE', 'WIND_DEBRIS', 'MANUAL', 'EXTERNAL',
]);

/** Building damage state codes. */
export const DamageState = Object.freeze({ NONE: 0, MINOR: 1, MODERATE: 2, SEVERE: 3, COLLAPSED: 4 });
/** code -> label for {@link DamageState}. */
export const DAMAGE_STATE_NAMES = Object.freeze(['NONE', 'MINOR', 'MODERATE', 'SEVERE', 'COLLAPSED']);

/** Hospital emergency status (strings). */
export const EmergencyStatus = Object.freeze({
  ACTIVE: 'ACTIVE', LIMITED: 'LIMITED', DIVERTED: 'DIVERTED', OFFLINE: 'OFFLINE',
});
/** All {@link EmergencyStatus} values, best -> worst. */
export const EMERGENCY_STATUS_NAMES = Object.freeze(['ACTIVE', 'LIMITED', 'DIVERTED', 'OFFLINE']);

/** Road accessibility of a facility (strings). */
export const Accessibility = Object.freeze({ OPEN: 'OPEN', LIMITED: 'LIMITED', CUT_OFF: 'CUT_OFF' });
/** All {@link Accessibility} values, best -> worst. */
export const ACCESSIBILITY_NAMES = Object.freeze(['OPEN', 'LIMITED', 'CUT_OFF']);

/** Shelter status (strings). */
export const ShelterStatus = Object.freeze({
  OPEN: 'OPEN', FILLING: 'FILLING', FULL: 'FULL', UNSAFE: 'UNSAFE', CLOSED: 'CLOSED',
});
/** All {@link ShelterStatus} values. */
export const SHELTER_STATUS_NAMES = Object.freeze(['OPEN', 'FILLING', 'FULL', 'UNSAFE', 'CLOSED']);

/** Critical-infrastructure facility status (strings; ARCHITECTURE section 9 `state.facilities`). */
export const FacilityStatus = Object.freeze({ OPERATIONAL: 'OPERATIONAL', DEGRADED: 'DEGRADED', OFFLINE: 'OFFLINE' });
/** All {@link FacilityStatus} values. */
export const FACILITY_STATUS_NAMES = Object.freeze(['OPERATIONAL', 'DEGRADED', 'OFFLINE']);

/** Scenario types (strings). */
export const ScenarioType = Object.freeze({
  FLOOD: 'flood', EARTHQUAKE: 'earthquake', CYCLONE: 'cyclone', LANDSLIDE: 'landslide', TSUNAMI: 'tsunami',
});
/** All scenario type strings. */
export const SCENARIO_TYPES = Object.freeze(['flood', 'earthquake', 'cyclone', 'landslide', 'tsunami']);

/** Risk heat-map modes (strings). */
export const RiskMode = Object.freeze({
  OVERALL: 'overall', FLOOD: 'flood', INFRASTRUCTURE: 'infrastructure', POPULATION: 'population',
  ROAD: 'road', HOSPITAL: 'hospital', SHELTER: 'shelter',
});
/** All risk mode strings (UI order). */
export const RISK_MODES = Object.freeze([
  'overall', 'flood', 'infrastructure', 'population', 'road', 'hospital', 'shelter',
]);

/** What kinds of object can be picked (`PickRef.kind`). */
export const PickKind = Object.freeze({
  BUILDING: 'building', ROAD: 'road', INTERSECTION: 'intersection', HOSPITAL: 'hospital', SHELTER: 'shelter',
  FACILITY: 'facility', LANDMARK: 'landmark', ZONE: 'zone', ROUTE: 'route', ANCHOR: 'anchor', WATER: 'water',
});
/** All pick kind strings. */
export const PICK_KINDS = Object.freeze([
  'building', 'road', 'intersection', 'hospital', 'shelter', 'facility', 'landmark', 'zone', 'route', 'anchor', 'water',
]);

/** Scenario/engine run status shown in `state.summary.status`. */
export const RunStatus = Object.freeze({ STANDBY: 'STANDBY', RUNNING: 'RUNNING', PAUSED: 'PAUSED', COMPLETE: 'COMPLETE' });
/** All run statuses. */
export const RUN_STATUS_NAMES = Object.freeze(['STANDBY', 'RUNNING', 'PAUSED', 'COMPLETE']);

/** Surface mask codes of `terrain/surface_mask.bin`. */
export const SurfaceType = Object.freeze({ LAND: 0, SEA: 1, INLAND_WATER: 2 });
/** code -> label for {@link SurfaceType}. */
export const SURFACE_TYPE_NAMES = Object.freeze(['land', 'sea', 'inland water']);

/** Land-cover codes of `terrain/landcover.bin`. */
export const LandCover = Object.freeze({
  UNMAPPED: 0, RESIDENTIAL: 1, COMMERCIAL_INDUSTRIAL: 2, INSTITUTIONAL: 3, FARMLAND: 4, FOREST_SCRUB: 5,
  RECREATION_SAND: 6, WETLAND: 7,
});
/** code -> label for {@link LandCover}. */
export const LANDCOVER_NAMES = Object.freeze([
  'unmapped/open', 'residential', 'commercial/industrial', 'institutional/public', 'farmland',
  'forest/scrub', 'recreation/beach/sand', 'wetland',
]);

/** Layer ids (exact strings; the 17 operator toggles + extras). */
export const LayerId = Object.freeze({
  BUILDINGS: 'buildings', ROADS: 'roads', TERRAIN: 'terrain', HOSPITALS: 'hospitals', SHELTERS: 'shelters',
  POPULATION: 'population', TRAFFIC: 'traffic', FLOOD_RISK: 'floodRisk', EARTHQUAKE_RISK: 'earthquakeRisk',
  CYCLONE_PATH: 'cyclonePath', LANDSLIDE_RISK: 'landslideRisk', TSUNAMI_INUNDATION: 'tsunamiInundation',
  DAMAGE_ZONES: 'damageZones', EVACUATION_ROUTES: 'evacuationRoutes', EMERGENCY_FACILITIES: 'emergencyFacilities',
  COASTLINE: 'coastline', WATER_BODIES: 'waterBodies',
  RISK_HEATMAP: 'riskHeatmap', LANDMARKS: 'landmarks', URBAN_AREAS: 'urbanAreas', OSM_BUILDINGS_3D: 'osmBuildings3d',
});
/** The 17 operator-toggle layer ids (REQUIREMENTS section 10), in requirement order. */
export const OPERATOR_LAYER_IDS = Object.freeze([
  'buildings', 'roads', 'terrain', 'hospitals', 'shelters', 'population', 'traffic', 'floodRisk',
  'earthquakeRisk', 'cyclonePath', 'landslideRisk', 'tsunamiInundation', 'damageZones', 'evacuationRoutes',
  'emergencyFacilities', 'coastline', 'waterBodies',
]);
/** All layer ids: the 17 operator toggles followed by the extras. */
export const LAYER_IDS = Object.freeze([
  ...OPERATOR_LAYER_IDS, 'riskHeatmap', 'landmarks', 'urbanAreas', 'osmBuildings3d',
]);

/**
 * Map a risk score in [0,1] to a {@link RiskLevel} code.
 * Thresholds: <0.2 LOW, <0.4 MODERATE, <0.6 HIGH, <0.8 SEVERE, >=0.8 CRITICAL. NaN/negative -> LOW, >1 -> CRITICAL.
 * @param {number} score
 * @returns {number} 0..4
 */
export function toRiskLevel(score) {
  if (!(score >= RISK_THRESHOLDS[0])) return 0; // also catches NaN
  if (score < RISK_THRESHOLDS[1]) return 1;
  if (score < RISK_THRESHOLDS[2]) return 2;
  if (score < RISK_THRESHOLDS[3]) return 3;
  return 4;
}

/**
 * Label of a risk level code (`'LOW'`..`'CRITICAL'`); out-of-range codes are clamped.
 * @param {number} level
 * @returns {string}
 */
export function riskLevelName(level) {
  const i = level | 0;
  return RISK_LEVEL_NAMES[i < 0 ? 0 : i > 4 ? 4 : i];
}

/**
 * Representative score at the centre of a risk level's band (LOW 0.1 ... CRITICAL 0.9).
 * @param {number} level
 * @returns {number}
 */
export function riskLevelCentre(level) {
  const i = Math.max(0, Math.min(4, level | 0));
  return i * 0.2 + 0.1;
}

/**
 * Whether `v` is a legal member of a string enum object (e.g. `isEnumValue(ScenarioType, 'flood')`).
 * @param {Object<string,string|number>} enumObj
 * @param {*} v
 * @returns {boolean}
 */
export function isEnumValue(enumObj, v) {
  for (const k of Object.keys(enumObj)) if (enumObj[k] === v) return true;
  return false;
}
