/**
 * Layer metadata (FOUNDATION): group order and per-layer defaults, ARCHITECTURE section 7.
 *
 * `LAYER_GROUPS` is the left-panel order. `LAYER_META[id]` gives label/group/order/default visibility so a
 * layer constructed with only `{id}` still gets sensible values (TwinLayer falls back to this table), and
 * so the UI can render a complete panel before any layer module has been loaded.
 *
 * Layer-level `classification` is the dominant provenance of what the layer draws; layers whose popups mix
 * classes (e.g. hospitals: REAL location, CONFIGURED state) say so in their own legend.
 *
 * No DOM, no Cesium.
 */

/**
 * Layer groups in panel order. `layers` lists layer ids in display order within the group.
 * @type {ReadonlyArray<{id:string,label:string,order:number,layers:ReadonlyArray<string>}>}
 */
export const LAYER_GROUPS = Object.freeze([
  group('BASE GEOGRAPHY', 0, ['coastline', 'waterBodies', 'terrain', 'urbanAreas', 'roads', 'buildings', 'landmarks', 'osmBuildings3d']),
  group('FACILITIES', 1, ['hospitals', 'shelters', 'emergencyFacilities']),
  group('POPULATION & TRAFFIC', 2, ['population', 'traffic']),
  group('RISK', 3, ['riskHeatmap', 'floodRisk', 'earthquakeRisk', 'landslideRisk']),
  group('DISASTER', 4, ['tsunamiInundation', 'cyclonePath', 'damageZones']),
  group('EVACUATION', 5, ['evacuationRoutes']),
]);

function group(id, order, layers) {
  return Object.freeze({ id, label: id, order, layers: Object.freeze(layers) });
}

/**
 * Per-layer defaults.
 * @type {Readonly<Record<string,{id:string,label:string,group:string,order:number,defaultVisible:boolean,classification:string,optional?:boolean}>>}
 */
export const LAYER_META = (() => {
  const defs = {
    coastline: ['Coastline', true, 'REAL'],
    waterBodies: ['Water Bodies', true, 'REAL'],
    terrain: ['Terrain Relief', true, 'REAL'],
    urbanAreas: ['Urban Areas', true, 'REAL'],
    roads: ['Roads', true, 'REAL'],
    buildings: ['Buildings', true, 'REAL'],
    landmarks: ['Landmarks', true, 'REAL'],
    osmBuildings3d: ['OSM 3D Buildings (Ion)', false, 'REAL', true],
    hospitals: ['Hospitals', true, 'REAL'],
    shelters: ['Shelters', true, 'REAL'],
    emergencyFacilities: ['Emergency Facilities', true, 'REAL'],
    population: ['Population', false, 'ESTIMATED'],
    traffic: ['Traffic', true, 'SIMULATED'],
    riskHeatmap: ['Risk Heatmap', false, 'SIMULATED'],
    floodRisk: ['Flood Risk', true, 'SIMULATED'],
    earthquakeRisk: ['Earthquake Risk', true, 'SIMULATED'],
    landslideRisk: ['Landslide Risk', true, 'SIMULATED'],
    tsunamiInundation: ['Tsunami Inundation', true, 'SIMULATED'],
    cyclonePath: ['Cyclone Path', true, 'SIMULATED'],
    damageZones: ['Damage Zones', true, 'SIMULATED'],
    evacuationRoutes: ['Evacuation Routes', true, 'SIMULATED'],
  };
  const meta = {};
  for (const g of LAYER_GROUPS) {
    g.layers.forEach((id, i) => {
      const [label, defaultVisible, classification, optional] = defs[id];
      meta[id] = Object.freeze({
        id, label, group: g.id, order: g.order * 100 + i, defaultVisible, classification,
        ...(optional ? { optional: true } : {}),
      });
    });
  }
  return Object.freeze(meta);
})();

/**
 * Group id a layer id belongs to (null for unknown ids).
 * @param {string} layerId
 * @returns {string|null}
 */
export function groupOfLayer(layerId) {
  return LAYER_META[layerId] ? LAYER_META[layerId].group : null;
}
