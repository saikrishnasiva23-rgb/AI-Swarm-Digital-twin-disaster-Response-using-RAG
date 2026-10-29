/**
 * Static catalogue of the datasets the twin knows about (FOUNDATION).
 *
 * This is DESCRIPTIVE metadata only (labels, groups, what each dataset is for). The authoritative record of
 * what was actually baked - classification, source, licence, feature counts, per-field classes, bbox - is
 * `public/geographic_data/manifest.json` (ARCHITECTURE section 5), merged on top of this by
 * `DataManager.provenance()`. Nothing here asserts a classification for baked data; the two entries for
 * `public/simulation_config/*` document files whose classification is fixed by ARCHITECTURE section 5.8
 * (they hold CONFIGURED / ESTIMATED seeds, never geographic truth).
 *
 * No DOM, no Cesium.
 */

/** Default URL prefix of the baked geographic data (served by Vite from `public/geographic_data/`). */
export const DEFAULT_BASE_URL = '/geographic_data/';
/** Default URL prefix of the CONFIGURED/SIMULATED seeds (`public/simulation_config/`). */
export const DEFAULT_SIMCONFIG_URL = '/simulation_config/';

/** Dataset ids of ARCHITECTURE section 5, in the order the provenance table lists them. */
export const DATASET_IDS = Object.freeze([
  'roads', 'roadgraph', 'intersections', 'buildings', 'hospitals', 'shelters', 'facilities', 'landmarks',
  'coastline', 'sea', 'waterBodies', 'waterways', 'boundaries', 'landuse', 'urbanExtent', 'dem',
]);

/** Datasets whose features are points that the GeoIndex indexes by default. */
export const POINT_DATASET_IDS = Object.freeze(['hospitals', 'shelters', 'facilities', 'landmarks']);

/**
 * Descriptive info per dataset id.
 * @type {Readonly<Record<string,{label:string, group:string, geometry:string, description:string}>>}
 */
export const DATASET_CATALOG = Object.freeze({
  roads: { label: 'Road network (segments)', group: 'Transport', geometry: 'LineString',
    description: 'Drivable road segments split at graph nodes; edge index == feature order.' },
  roadgraph: { label: 'Routing graph', group: 'Transport', geometry: 'graph',
    description: 'Compact node/edge arrays for routing; edge i corresponds to roads feature i.' },
  intersections: { label: 'Intersections', group: 'Transport', geometry: 'Point',
    description: 'Graph nodes with degree >= 3 or traffic signals.' },
  buildings: { label: 'Building footprints', group: 'Buildings', geometry: 'Polygon (chunked)',
    description: 'Footprints with type/height/population attributes, chunked in 0.01 degree tiles.' },
  hospitals: { label: 'Hospitals', group: 'Facilities', geometry: 'Point',
    description: 'Hospitals and health centres with curated keys for the seven required hospitals.' },
  shelters: { label: 'Shelters (candidates)', group: 'Facilities', geometry: 'Point',
    description: 'Real buildings suitable as emergency shelters, with estimated capacity.' },
  facilities: { label: 'Emergency & public facilities', group: 'Facilities', geometry: 'Point',
    description: 'Fire, police, ambulance, government, transport and critical infrastructure.' },
  landmarks: { label: 'Landmarks', group: 'Facilities', geometry: 'Point',
    description: 'Monuments, temples, beaches, parks and other well-known places.' },
  coastline: { label: 'Coastline', group: 'Geography', geometry: 'LineString',
    description: 'Bay of Bengal shoreline clipped to the simulation region.' },
  sea: { label: 'Sea polygon', group: 'Geography', geometry: 'Polygon',
    description: 'Sea inside the simulation bbox, closed along the bbox edges.' },
  waterBodies: { label: 'Water bodies', group: 'Geography', geometry: 'Polygon',
    description: 'Lakes, lagoons, ponds, reservoirs, rivers, canals, wetlands.' },
  waterways: { label: 'Waterways', group: 'Geography', geometry: 'LineString',
    description: 'Rivers, canals, streams and drains.' },
  boundaries: { label: 'Administrative boundaries', group: 'Geography', geometry: 'LineString/Polygon',
    description: 'UT, district, taluk, commune and municipality boundaries where mapped.' },
  landuse: { label: 'Land use', group: 'Geography', geometry: 'Polygon',
    description: 'Simplified land-use polygons within the simulation region.' },
  urbanExtent: { label: 'Urban extent', group: 'Geography', geometry: 'Polygon',
    description: 'Built-up extent polygons.' },
  dem: { label: 'Terrain rasters (DEM package)', group: 'Terrain', geometry: 'raster',
    description: 'Elevation, surface mask, land cover and population rasters on the canonical grid.' },
});

/**
 * Seeds under `public/simulation_config/` and their fixed classification (ARCHITECTURE section 5.8).
 * @type {Readonly<Record<string,{file:string,label:string,classification:string,notes:string}>>}
 */
export const SIMULATION_CONFIG_CATALOG = Object.freeze({
  hospital_state: {
    file: 'hospital_state.json',
    label: 'Hospital capacity seeds',
    classification: 'CONFIGURED',
    notes: 'Illustrative bed/ICU/generator values, not official data; replace with official figures.',
  },
  population: {
    file: 'population.json',
    label: 'Population model target',
    classification: 'ESTIMATED',
    notes: 'Configured target total used to scale the per-building population estimate; not census data.',
  },
});

/**
 * Human-readable label of a dataset id (falls back to the id).
 * @param {string} id
 * @returns {string}
 */
export function datasetLabel(id) {
  return DATASET_CATALOG[id] ? DATASET_CATALOG[id].label : id;
}
