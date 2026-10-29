/**
 * poi-common.mjs — shared helpers for the facility point datasets (DATA-BUILD-POI; ARCHITECTURE §5.5 common
 * fields): display names, the §5.5 common property block, footprint resolution and a small de-duplicator.
 */
import { elementGeometry, simplifyRing, round6, haversineM, distanceToRingM, pointInRing } from './poi-geo.mjs';
import { nameMatch } from './poi-names.mjs';
import { osmId } from './poi-io.mjs';
import { addressOf } from './poi-hospitals.mjs';

export const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim().replace(/\s+/g, ' ') : null);
const LATIN = /[A-Za-z]/;

/**
 * Display name: OSM `name`; when that is written only in a non-Latin script, `name:en` (then `name:fr`) is
 * used and the original goes to nameLocal. Returns {name, nameLocal}.
 */
export function namesOf(tags) {
  const name = clean(tags.name);
  const en = clean(tags['name:en']);
  const fr = clean(tags['name:fr']);
  const ta = clean(tags['name:ta']);
  if (name && !LATIN.test(name)) return { name: en || fr || name, nameLocal: name };
  return { name: name || en || null, nameLocal: ta || (fr && fr !== name ? fr : null) };
}

/**
 * Wrap an Overpass element with geometry + optional footprint from the containing raw building (nodes only).
 * @param {object} el
 * @param {{containing:Function}|null} buildings
 */
export function wrapElement(el, buildings = null) {
  const geom = elementGeometry(el);
  let footprintRing = geom.ring;
  let footprintArea = geom.areaM2;
  let footprintSource = geom.ring ? osmId(el) : null;
  let footprintLevels = null;
  if (!footprintRing && buildings && el.type === 'node') {
    const b = buildings.containing(geom.lon, geom.lat);
    if (b) {
      footprintRing = b.ring;
      footprintArea = b.areaM2;
      footprintSource = `${b.id} (building containing the node)`;
      footprintLevels = b.levels;
    }
  }
  const t = el.tags || {};
  const lv = Number.parseFloat(t['building:levels']);
  return {
    id: osmId(el),
    el,
    tags: t,
    geom,
    lon: geom.lon,
    lat: geom.lat,
    footprintRing,
    footprintArea,
    footprintSource,
    levels: Number.isFinite(lv) && lv > 0 ? lv : footprintLevels,
    ...namesOf(t),
  };
}

/** §5.5 common property block (id prefix e.g. 'F-'). */
export function commonProps(prefix, r) {
  return {
    id: `${prefix}${r.id}`,
    osmId: r.id,
    name: r.name,
    nameLocal: r.nameLocal || null,
    locationSource: r.geom.locationSource,
    footprint: r.footprintRing ? simplifyRing(r.footprintRing, 60, 0.25) : null,
    footprintAreaM2: r.footprintRing ? Math.round(r.footprintArea) : 0,
    footprintSource: r.footprintSource,
    address: addressOf(r.tags),
    phone: clean(r.tags.phone) || clean(r.tags['contact:phone']),
    website: clean(r.tags.website) || clean(r.tags['contact:website']),
  };
}

/** GeoJSON Point feature with id repeated in properties (§5). */
export function pointFeature(props, lon, lat) {
  return { type: 'Feature', id: props.id, geometry: { type: 'Point', coordinates: [round6(lon), round6(lat)] }, properties: props };
}

/** point↔footprint aware distance between wrapped records (m). */
export function wrappedDist(a, b) {
  let d = haversineM(a.lon, a.lat, b.lon, b.lat);
  if (a.geom.ring) d = Math.min(d, distanceToRingM(b.lon, b.lat, a.geom.ring));
  if (b.geom.ring) d = Math.min(d, distanceToRingM(a.lon, a.lat, b.geom.ring));
  return d;
}

/**
 * Greedy de-duplication of wrapped records of the SAME kind: records are merged into the first (richest) one
 * when (a) they share a wikidata id, (b) names match (poi-names) within `nameRadius` m, (c) one is unnamed and
 * lies within `unnamedRadius` m, or (d) a node lies inside the other's polygon with a compatible/no name.
 * @param {object[]} recs wrapped records with .kind
 * @returns {{kept:object[], merges:Array<{keep:string, drop:string, reason:string, distM:number}>}}
 */
export function dedupeByKind(recs, { nameRadius = 250, unnamedRadius = 150, rank = () => 0 } = {}) {
  const sorted = recs.slice().sort((a, b) => rank(b) - rank(a) || (a.id < b.id ? -1 : 1));
  const kept = [];
  const merges = [];
  for (const r of sorted) {
    let into = null;
    let reason = null;
    let dist = 0;
    for (const k of kept) {
      if (k.kind !== r.kind) continue;
      const d = wrappedDist(k, r);
      const wk = k.tags.wikidata;
      if (wk && wk === r.tags.wikidata) {
        into = k;
        reason = `same wikidata ${wk}`;
      } else if (k.name && r.name && d <= nameRadius && nameMatch(k.name, r.name)) {
        into = k;
        reason = `same name within ${nameRadius} m`;
      } else if ((!k.name || !r.name) && d <= unnamedRadius) {
        into = k;
        reason = `unnamed record within ${unnamedRadius} m of a same-kind record`;
      } else if (d === 0 && ((k.geom.ring && pointInRing(r.lon, r.lat, k.geom.ring)) || (r.geom.ring && pointInRing(k.lon, k.lat, r.geom.ring))) && (!k.name || !r.name || nameMatch(k.name, r.name))) {
        into = k;
        reason = 'node inside the other record\'s polygon';
      }
      if (into) {
        dist = d;
        break;
      }
    }
    if (into) {
      (into.mergedIds = into.mergedIds || [into.id]).push(r.id);
      if (!into.name && r.name) {
        into.name = r.name;
        into.nameLocal = r.nameLocal;
      }
      if (!into.footprintRing && r.footprintRing) {
        into.footprintRing = r.footprintRing;
        into.footprintArea = r.footprintArea;
        into.footprintSource = r.footprintSource;
      }
      merges.push({ keep: into.id, drop: r.id, reason, distM: Math.round(dist) });
    } else kept.push(r);
  }
  return { kept, merges };
}
