/**
 * DATA-BUILD-BUILDINGS — link building footprints to the finished facility datasets (hospitals, shelters,
 * facilities .geojson of DATA-BUILD-POI; read-only) → `facilityId` (+ type when the building's own tags are generic).
 *
 * Match levels (lower wins; ties → smaller facility footprint, then hospitals > facilities > shelters, then id):
 *   1 "osm-id"       the building's OSM id equals the facility's osmId, one of its osmIdsMerged, or the element named
 *                    in its footprintSource ("w735111710 (OSM building containing the node)").
 *   2 "contains"     the facility is an OSM node lying inside the building ring, OR the building centroid lies inside
 *                    a facility footprint that is itself a building (its source element is in the building set).
 *   3 "site"         the building centroid lies inside a facility footprint that is NOT a building (campus / compound
 *                    / site outline, e.g. the JIPMER campus relation) — the building belongs to that facility's site.
 *   name rule (only the 7 REQUIRED hospitals, whose shortName is a distinctive acronym such as IGMCRI/JIPMER): a
 *                    building whose own OSM name contains that acronym as a word and whose centroid is within
 *                    NAME_LINK_MAX_M of the hospital point → level 2 when the name also says "hospital" (e.g.
 *                    "Hospital Block, IGMCRI" — the hospital point is a node outside the block), else level 3
 *                    (hostels / academic blocks of that institution).
 * Type: at levels 1–2 a building whose type is not from its own specific tags (typeSource 'inferred', or
 * building=yes without amenity-like tags) takes the facility's type with typeSource 'osm:amenity' (the facility
 * category comes from that OSM element's amenity/healthcare/emergency tags); at level 3 such a building takes the
 * facility's type with typeSource 'inferred' unless its own name already hinted a type ("Girls Hostel"). Buildings with specific own tags keep their type (most specific
 * REAL evidence wins); facilityId is still set.
 */
import fs from 'node:fs';
import path from 'node:path';
import { GEO_DIR, readJSON } from './bld-io.mjs';
import { pointInRing, ringBBox, ringAreaM2, haversineM } from './bld-geom.mjs';

/** max distance (m) between a required hospital's point and a building linked by the acronym name rule */
export const NAME_LINK_MAX_M = 600;

export const FACILITY_DATASETS = ['hospitals', 'facilities', 'shelters']; // priority order for ties

const SHELTER_KIND_TYPE = { school: 'education', college: 'education', community_centre: 'public', townhall: 'public',
  stadium: 'public', shelter: 'public', assembly_point: 'public', government: 'institutional', place_of_worship: 'religious' };
const FACILITY_KIND_TYPE = { fire_station: 'public', police: 'public', ambulance_station: 'public', disaster_management: 'public',
  airport: 'public', railway_station: 'public', bus_station: 'public', port: 'public', helipad: 'public',
  government_office: 'institutional', lighthouse: 'utility', power_substation: 'utility', water_works: 'utility',
  telecom: 'utility', fuel: 'commercial' };

/** building type implied by a facility feature */
export function facilityType(dataset, props) {
  if (dataset === 'hospitals') return 'healthcare';
  if (dataset === 'shelters') return SHELTER_KIND_TYPE[props.kind] || 'public';
  return FACILITY_KIND_TYPE[props.kind] || 'public';
}

const osmIdOf = (s) => {
  const m = typeof s === 'string' ? s.match(/^([nwr]\d+)/) : null;
  return m ? m[1] : null;
};

/**
 * Load the facility datasets that exist.
 * @returns {{facilities:Array<object>, missing:string[]}}
 */
export function loadFacilities() {
  const facilities = [];
  const missing = [];
  for (const ds of FACILITY_DATASETS) {
    const file = path.resolve(GEO_DIR, `${ds}.geojson`);
    if (!fs.existsSync(file)) { missing.push(ds); continue; }
    const fc = readJSON(file);
    for (const f of fc.features) {
      const p = f.properties || {};
      const ids = new Set();
      if (p.osmId) ids.add(p.osmId);
      for (const m of p.osmIdsMerged || []) ids.add(m);
      const src = osmIdOf(p.footprintSource);
      if (src) ids.add(src);
      const ring = Array.isArray(p.footprint) && p.footprint.length >= 4 ? p.footprint : null;
      facilities.push({
        id: String(p.id ?? f.id), dataset: ds, kind: p.kind || p.category || null, name: p.name || null,
        type: facilityType(ds, p), osmIds: ids, footprintSourceId: src || (ring ? p.osmId : null),
        isNode: p.locationSource === 'osm-node', lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
        ring, ringBBox: ring ? ringBBox(ring) : null, ringArea: ring ? (p.footprintAreaM2 || ringAreaM2(ring)) : Infinity,
        curatedKey: p.curatedKey || null, shortName: p.shortName || null,
      });
    }
  }
  return { facilities, missing };
}

/**
 * Match facilities to buildings.
 * @param {Array<{id:string, ring:number[][], bbox:number[], centroid:number[], name?:string|null}>} buildings
 * @param {Array<object>} facilities from loadFacilities()
 * @returns {{match:Map<number,{facility:object, level:number}>, perFacility:Map<string,number>}}
 */
export function matchFacilities(buildings, facilities) {
  const byId = new Map();
  buildings.forEach((b, i) => byId.set(b.id, i));
  // grid buckets of building bboxes (0.002°) for point-in-building lookups
  const G = 0.002;
  const buckets = new Map();
  const key = (cx, cy) => `${cx},${cy}`;
  buildings.forEach((b, i) => {
    for (let cx = Math.floor(b.bbox[0] / G); cx <= Math.floor(b.bbox[2] / G); cx++) {
      for (let cy = Math.floor(b.bbox[1] / G); cy <= Math.floor(b.bbox[3] / G); cy++) {
        const k = key(cx, cy);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(i);
      }
    }
  });
  const rank = (c) => [c.level, c.facility.ringArea, FACILITY_DATASETS.indexOf(c.facility.dataset), c.facility.id];
  const better = (a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let k = 0; k < ra.length; k++) {
      if (ra[k] < rb[k]) return true;
      if (ra[k] > rb[k]) return false;
    }
    return false;
  };
  const match = new Map();
  const offer = (i, facility, level) => {
    const c = { facility, level };
    const cur = match.get(i);
    if (!cur || better(c, cur)) match.set(i, c);
  };
  for (const f of facilities) {
    // level 1: same OSM id
    let footprintIsBuilding = false;
    for (const oid of f.osmIds) {
      const i = byId.get(oid);
      if (i !== undefined) {
        offer(i, f, 1);
        if (oid === f.footprintSourceId) footprintIsBuilding = true;
      }
    }
    // level 2a: facility node inside a building ring
    if (f.isNode) {
      const cand = buckets.get(key(Math.floor(f.lon / G), Math.floor(f.lat / G))) || [];
      for (const i of cand) {
        const b = buildings[i];
        if (f.lon < b.bbox[0] || f.lon > b.bbox[2] || f.lat < b.bbox[1] || f.lat > b.bbox[3]) continue;
        if (pointInRing(f.lon, f.lat, b.ring)) offer(i, f, 2);
      }
    }
    // level 2b / 3: building centroid inside the facility footprint
    if (f.ring) {
      const [w, s, e, n] = f.ringBBox;
      const seen = new Set();
      for (let cx = Math.floor(w / G); cx <= Math.floor(e / G); cx++) {
        for (let cy = Math.floor(s / G); cy <= Math.floor(n / G); cy++) {
          for (const i of buckets.get(key(cx, cy)) || []) {
            if (seen.has(i)) continue;
            seen.add(i);
            const [lon, lat] = buildings[i].centroid;
            if (lon < w || lon > e || lat < s || lat > n) continue;
            if (pointInRing(lon, lat, f.ring)) offer(i, f, footprintIsBuilding ? 2 : 3);
          }
        }
      }
    }
  }
  // name rule for the required hospitals
  for (const f of facilities) {
    if (f.dataset !== 'hospitals' || !f.curatedKey || !f.shortName || f.shortName.length < 4) continue;
    const re = new RegExp(`\\b${f.shortName.replace(/[^A-Za-z0-9]/g, '')}\\b`, 'i');
    buildings.forEach((b, i) => {
      if (!b.name || !re.test(b.name)) return;
      if (haversineM(f.lon, f.lat, b.centroid[0], b.centroid[1]) > NAME_LINK_MAX_M) return;
      offer(i, f, /hospital/i.test(b.name) ? 2 : 3);
    });
  }
  const perFacility = new Map();
  for (const { facility } of match.values()) perFacility.set(facility.id, (perFacility.get(facility.id) || 0) + 1);
  return { match, perFacility };
}
