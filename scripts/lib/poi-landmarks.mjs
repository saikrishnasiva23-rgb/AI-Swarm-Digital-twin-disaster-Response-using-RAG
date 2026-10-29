/**
 * poi-landmarks.mjs — landmarks dataset (DATA-BUILD-POI; ARCHITECTURE §5.5 landmarks).
 *
 * Source: raw OSM 'landmarks' dataset (tourism/historic/beach/park/garden/notable worship & markets + the by-name
 * supplement) plus NAMED buildings of the raw 'buildings' dataset that match a must-have landmark (Raj Nivas is
 * mapped only as a building "Palais du Governeur" / name:en "Governor's Residence").
 * Kinds (exact enum): monument | temple | church | mosque | museum | beach | park | heritage | viewpoint | market |
 * institution. Only NAMED objects of a landmark kind are kept; the supplement's incidental matches (cafés,
 * hotels, shops, offices, streets, hospitals…) are dropped. Colleges/universities/libraries count as
 * 'institution' only when they carry a wikidata id (notability). Bus stops, paths, shops, benches and graves
 * without notability are never landmarks (nonLandmarkReason). Several OSM objects of ONE physical landmark are
 * merged across kinds (mergeLandmarks: same wikidata, equal names, same distinctive name, node inside polygon);
 * each feature lists them in osmIdsMerged + dedupNote.
 * MUST_HAVE lists the landmarks ARCHITECTURE §5.5 requires "if OSM has them"; the build reports found/missing.
 */
import { wrapElement, commonProps, pointFeature, wrappedDist, clean } from './poi-common.mjs';
import { round6, haversineM, pointInRing } from './poi-geo.mjs';
import { nameMatch, nameTokens, distinctiveTokens, fuzzySetEqual } from './poi-names.mjs';

export const LANDMARK_KINDS = ['monument', 'temple', 'church', 'mosque', 'museum', 'beach', 'park', 'heritage', 'viewpoint', 'market', 'institution'];

/**
 * Must-have landmarks: `re` matched against name/name:en/name:fr/alt names; `kinds` restricts; `near` picks the
 * intended object when several match (the famous Gandhi statue is the one on the Beach Road promenade, the
 * Botanical Garden is the one in Puducherry town rather than Auroville's).
 */
export const MUST_HAVE = [
  { key: 'raj-nivas', label: 'Raj Nivas', re: /raj nivas|raj bhavan|palais du gouv?erneur|governor'?s residence/i, displayName: 'Raj Nivas (Governor\'s Residence)' },
  { key: 'rock-beach-promenade', label: 'Rock Beach / Promenade', re: /rock beach|promenade|plage de pondich/i, kinds: ['beach', 'park', 'heritage', 'viewpoint'] },
  { key: 'gandhi-statue', label: 'Gandhi statue', re: /gandhi/i, kinds: ['monument'], near: { lat: 11.9325, lon: 79.8358, maxM: 800 } },
  { key: 'sacred-heart-basilica', label: 'Sacred Heart Basilica', re: /sacred heart/i, kinds: ['church'] },
  { key: 'manakula-vinayagar-temple', label: 'Manakula Vinayagar Temple', re: /manakula vinaya[gk]ar (temple|kovil)/i, kinds: ['temple'] },
  { key: 'sri-aurobindo-ashram', label: 'Sri Aurobindo Ashram', re: /^sri aurobindo ashram$/i },
  { key: 'botanical-garden', label: 'Botanical Garden', re: /botanical gard/i, kinds: ['park'], near: { lat: 11.9284, lon: 79.8227, maxM: 1500 } },
  { key: 'auroville-matrimandir', label: 'Auroville / Matrimandir', re: /matrimandir|auroville/i },
  { key: 'paradise-beach', label: 'Paradise Beach', re: /paradise beach/i, kinds: ['beach'] },
  { key: 'chunnambar', label: 'Chunnambar', re: /chunnambar/i },
  { key: 'bharathi-park', label: 'Bharathi Park', re: /bharathi park|parc bharathi/i, kinds: ['park'] },
  { key: 'puducherry-lighthouse', label: 'Puducherry Lighthouse', re: /light ?house|கலங்கரை விளக்கம்/i },
];

/**
 * Objects that are never landmarks although their names can look like one (documented, counted under `dropped`):
 * bus stops / platforms ("Matrimandir View Point" is a bus stop), paths ("Path to Matrimandir Viewpoint"), shops /
 * ticket counters, benches, and graves without notability (a pet's tomb tagged historic=tomb).
 * @returns {string|null} reason
 */
export function nonLandmarkReason(t) {
  const name = `${t.name || ''} ${t['name:en'] || ''}`;
  if (t.highway || t.public_transport) return 'transport stop / path (highway or public_transport tag)';
  if (t.shop) return 'shop / ticket counter';
  if (t.amenity === 'bench' || (t.tourism === 'attraction' && /\bbench(es)?\b/i.test(name))) return 'bench';
  if (t.tourism === 'attraction' && /\bbus stop\b/i.test(name)) return 'transport stop / path (highway or public_transport tag)';
  if (t.historic === 'tomb' && !t.wikidata && !t.wikipedia) return 'grave / tomb without notability (no wikidata/wikipedia)';
  return null;
}

/** landmark kind of a raw element (null = not a landmark). */
export function landmarkKindOf(t) {
  const name = `${t.name || ''} ${t['name:en'] || ''}`;
  const rel = t.religion || '';
  if (nonLandmarkReason(t)) return null;
  const worship = t.amenity === 'place_of_worship' || /^(temple|church|cathedral|chapel|mosque|shrine)$/.test(t.building || '');
  if (worship) {
    if (rel === 'christian' || /church|cathedral|chapel|basilica/i.test(`${t.building || ''} ${name}`)) return 'church';
    if (rel === 'muslim' || /mosque|masjid/i.test(`${t.building || ''} ${name}`)) return 'mosque';
    if (rel === 'hindu' || /temple|kovil|koil/i.test(`${t.building || ''} ${name}`)) return 'temple';
    return 'heritage';
  }
  if (t.tourism === 'museum' || t.tourism === 'gallery') return 'museum';
  if (t.tourism === 'viewpoint' || /view ?point/i.test(name)) return 'viewpoint';
  if (t.natural === 'beach') return 'beach';
  if (t.leisure === 'park' || t.leisure === 'garden') return 'park';
  if (t.amenity === 'marketplace') return 'market';
  if (/^(monument|memorial|statue)$/.test(t.historic || '') || (t.tourism === 'artwork' && /^(statue|bust|sculpture|memorial)$/.test(t.artwork_type || ''))) return 'monument';
  if (t.man_made === 'lighthouse' || t.building === 'lighthouse') return 'heritage';
  if (t.historic) return 'heritage';
  if (t.landuse === 'religious' && /ashram/i.test(name)) return 'institution';
  if (t.tourism === 'attraction') {
    if (/beach/i.test(name)) return 'beach';
    if (/ashram|visitors? cent(re|er)|institute|foundation/i.test(name)) return 'institution';
    if (/boat|lake|backwater|garden|park/i.test(name)) return 'park';
    return 'heritage';
  }
  if (/^(college|university|research_institute|library)$/.test(t.amenity || '') && t.wikidata) return 'institution';
  return null;
}

/**
 * A bare tourism=attraction record: no other landmark-defining tag. Such records are usually a second OSM object
 * for a landmark mapped elsewhere (e.g. an attraction node "Basilica of the Sacred Heart of Jesus" 8 m from the
 * church polygon, "Notre-Dame de Pondicherry" inside the Immaculate Conception Cathedral polygon).
 */
export function attractionOnly(t) {
  return t.tourism === 'attraction' && !t.historic && !t.natural && !t.leisure && !t.man_made && t.amenity !== 'place_of_worship' && t.building !== 'lighthouse' && !t.wikidata;
}

const NAME_KEYS = ['name', 'name:en', 'name:fr', 'alt_name', 'official_name'];
const MATCH_RANK = { equal: 3, same: 2, subset: 1 };
function aliasesOf(r) {
  const out = [r.name];
  for (const k of NAME_KEYS) for (const v of String(r.tags[k] || '').split(';')) out.push(clean(v));
  return [...new Set(out.filter(Boolean))];
}
/**
 * Landmark name similarity (stricter than the facility rule: "Market" vs "Farmers' Market" or "Sculpture" vs
 * "Hill with Park Sculpture" are different objects): 'equal' (poi-names equal), 'same' (identical distinctive
 * tokens, spelling variants allowed: "Pondy Marina" / "Pondy Marina Beach"), 'subset' (one name's distinctive
 * tokens inside the other's: "Eden Beach" / "Eden Beach - Blue flag Beach"), else null.
 */
export function landmarkNameMatch(x, y) {
  const m = nameMatch(x, y);
  if (!m || m === 'generic-subset') return null;
  if (m === 'equal') return 'equal';
  const da = distinctiveTokens(nameTokens(x));
  const db = distinctiveTokens(nameTokens(y));
  if (da.size && db.size && da.size === db.size && [...da].every((t) => db.has(t))) return 'same';
  if (fuzzySetEqual(da, db)) return 'same';
  return 'subset';
}
function bestNameMatch(a, b) {
  let best = null;
  for (const x of aliasesOf(a)) for (const y of aliasesOf(b)) {
    const m = landmarkNameMatch(x, y);
    if (m && (!best || MATCH_RANK[m] > MATCH_RANK[best])) best = m;
  }
  return best;
}
/** a separately named beach ("Eden Beach - Blue flag Beach") — not swallowed by the larger beach polygon around it */
const namedBeach = (r) => /\bbeach\b/i.test(r.name || '') && distinctiveTokens(nameTokens(r.name)).size > 0;
const nodeInside = (a, b) => !!(b.geom.ring && a.el.type === 'node' && pointInRing(a.lon, a.lat, b.geom.ring));

/**
 * Landmark de-duplication ACROSS kinds (one feature per physical landmark). Records (highest rank first) are
 * merged into the NEAREST kept record that satisfies one rule:
 *   a. same wikidata id;
 *   b. names equal (poi-names 'equal', incl. spelling variants) within 300 m — any kinds (a monument node and a
 *      park polygon both named "National Fossil Wood Park");
 *   c. identical distinctive tokens ('same') within 500 m when the kinds are equal or one record is a bare
 *      tourism=attraction ("Pondy Marina" / "Pondy Marina Beach"); a distinctive-name SUBSET only with a bare
 *      attraction record ("Eden Beach" / "Eden Beach - Blue flag Beach");
 *   d. a node inside the other's polygon with a compatible name, or a bare attraction node inside a landmark
 *      polygon, or a beach node inside a beach polygon unless it is itself a separately named "… Beach"
 *      ("Promenade" inside "La plage de Pondichéry" is the same beach).
 * Distinct objects stay separate (a statue inside a park, the Matrimandir and the Matrimandir viewpoint, the old
 * and the new lighthouse, "Market" and "Farmers' Market", the Ashram and its Golconde Dormitory).
 * @returns {{kept:object[], merges:Array<{keep:string, drop:string, reason:string, distM:number}>}}
 */
export function mergeLandmarks(recs, rank) {
  const sorted = recs.slice().sort((a, b) => rank(b) - rank(a) || (a.id < b.id ? -1 : 1));
  const kept = [];
  const merges = [];
  for (const r of sorted) {
    let best = null;
    for (const k of kept) {
      const d = wrappedDist(k, r);
      if (d > 500) continue;
      const m = bestNameMatch(k, r);
      const inside = nodeInside(r, k) || nodeInside(k, r);
      let reason = null;
      const bare = attractionOnly(r.tags) || attractionOnly(k.tags);
      if (k.tags.wikidata && k.tags.wikidata === r.tags.wikidata) reason = `same wikidata ${k.tags.wikidata}`;
      else if (m === 'equal' && d <= 300) reason = 'same name within 300 m';
      else if (m === 'same' && (k.kind === r.kind || bare)) reason = `same distinctive name within 500 m (${k.kind === r.kind ? 'same kind' : 'bare tourism=attraction record'})`;
      else if (m === 'subset' && bare) reason = 'distinctive name contained in the other name, within 500 m (bare tourism=attraction record)';
      else if (inside && m) reason = "node inside the other record's polygon (compatible name)";
      else if (inside && attractionOnly(r.tags)) reason = 'bare tourism=attraction node inside the landmark polygon';
      else if (inside && k.kind === 'beach' && r.kind === 'beach' && !namedBeach(r)) reason = 'beach node inside the beach polygon';
      if (reason && (!best || d < best.d)) best = { k, d, reason };
    }
    if (!best) {
      kept.push(r);
      continue;
    }
    const into = best.k;
    (into.mergedIds = into.mergedIds || [into.id]).push(r.id);
    (into.mergedNames = into.mergedNames || []).push(r.name);
    if (!into.footprintRing && r.footprintRing) {
      into.footprintRing = r.footprintRing;
      into.footprintArea = r.footprintArea;
      into.footprintSource = r.footprintSource;
    }
    merges.push({ keep: into.id, drop: r.id, keepName: into.name, dropName: r.name, reason: best.reason, distM: Math.round(best.d) });
  }
  return { kept, merges };
}

/**
 * @param {{landmarkEls:object[], buildingEls:object[], buildings:object, places:object, region:object, dem:object, fetchedAt:string}} p
 */
export function buildLandmarks({ landmarkEls, buildingEls, buildings, places, region, dem, fetchedAt }) {
  const recs = [];
  const dropped = {};
  const seen = new Set();
  const namesOfTags = (t) => [t.name, t['name:en'], t['name:fr'], t.alt_name].filter(Boolean);
  let missingKeys = null;
  const consider = (el, fromBuildings) => {
    const t = el.tags || {};
    let kind = landmarkKindOf(t);
    if (fromBuildings) {
      // named buildings only enter for a must-have landmark that the landmark data does not contain
      const mh = MUST_HAVE.find((m) => missingKeys.has(m.key) && namesOfTags(t).some((n) => m.re.test(n)));
      if (!mh) return;
      kind = kind && (!mh.kinds || mh.kinds.includes(kind)) ? kind : (mh.kinds && mh.kinds[0]) || 'heritage';
    }
    if (!kind) {
      const why = nonLandmarkReason(t) || 'not a landmark kind';
      dropped[why] = (dropped[why] || 0) + 1;
      return;
    }
    const r = wrapElement(el, buildings);
    if (seen.has(r.id)) return;
    seen.add(r.id);
    if (!r.name) {
      dropped['unnamed'] = (dropped['unnamed'] || 0) + 1;
      return;
    }
    r.kind = kind;
    r.fromBuildings = fromBuildings;
    recs.push(r);
  };
  for (const el of landmarkEls) consider(el, false);
  missingKeys = new Set(MUST_HAVE.filter((m) => !recs.some((r) => namesOfTags(r.tags).concat(r.name || []).some((n) => m.re.test(n)) && (!m.kinds || m.kinds.includes(r.kind)))).map((m) => m.key));
  const supplementedFromBuildings = [];
  for (const el of buildingEls) {
    if (!el.tags || !el.tags.name) continue;
    const before = recs.length;
    consider(el, true);
    if (recs.length > before) supplementedFromBuildings.push(recs[recs.length - 1].id);
  }

  const rank = (r) => (attractionOnly(r.tags) ? -5 : 0) + (r.tags.wikidata ? 3 : 0) + (r.geom.ring ? 1 : 0) + (r.tags.wikipedia ? 1 : 0) + Object.keys(r.tags).length * 0.02;
  const { kept, merges } = mergeLandmarks(recs, rank);

  // must-have resolution
  const mustHave = MUST_HAVE.map((m) => {
    let cands = kept.filter((r) => [r.name, r.tags.name, r.tags['name:en'], r.tags['name:fr'], r.tags.alt_name].filter(Boolean).some((n) => m.re.test(n)) && (!m.kinds || m.kinds.includes(r.kind)));
    if (m.near) cands = cands.filter((r) => haversineM(r.lon, r.lat, m.near.lon, m.near.lat) <= m.near.maxM).sort((a, b) => haversineM(a.lon, a.lat, m.near.lon, m.near.lat) - haversineM(b.lon, b.lat, m.near.lon, m.near.lat));
    else cands.sort((a, b) => rank(b) - rank(a));
    for (const c of cands) (c.mustHaveKeys = c.mustHaveKeys || []).push(m.key);
    if (cands[0] && m.displayName) cands[0].displayOverride = m.displayName;
    return { key: m.key, label: m.label, found: cands.length > 0, matches: cands.map((c) => ({ id: `L-${c.id}`, name: c.name, kind: c.kind, lat: round6(c.lat), lon: round6(c.lon) })) };
  });

  const features = kept.map((r) => {
    const place = places.nearest(r.lon, r.lat);
    const elev = dem.sample(r.lon, r.lat);
    const base = commonProps('L-', r);
    const props = {
      ...base,
      name: r.displayOverride || r.name,
      osmName: clean(r.tags.name),
      nameNote: r.displayOverride ? `display name from the must-have list; OSM name "${clean(r.tags.name)}"${r.tags['name:en'] ? `, name:en "${clean(r.tags['name:en'])}"` : ''}` : null,
      kind: r.kind,
      wikidata: clean(r.tags.wikidata),
      wikipedia: clean(r.tags.wikipedia),
      mustHaveKeys: r.mustHaveKeys || [],
      osmTags: Object.fromEntries(['tourism', 'historic', 'natural', 'leisure', 'amenity', 'religion', 'building', 'man_made', 'artwork_type', 'landuse', 'heritage', 'start_date', 'height'].filter((k) => r.tags[k]).map((k) => [k, r.tags[k]])),
      osmIdsMerged: r.mergedIds || [r.id],
      dedupNote: r.mergedIds
        ? `Merged ${r.mergedIds.length} OSM records of one landmark (primary ${r.id}): ${merges
            .filter((m) => m.keep === r.id)
            .map((m) => `${m.drop} "${m.dropName}" — ${m.reason} (${m.distM} m)`)
            .join('; ')}`
        : null,
      area: place ? place.name : null,
      region: region.classify(r.lon, r.lat),
      elevM: Number.isFinite(elev) ? Math.round(elev * 10) / 10 : null,
      latitude: round6(r.lat),
      longitude: round6(r.lon),
      source: `OpenStreetMap (ODbL) ${r.el.type} ${r.el.id}${r.fromBuildings ? ' (raw buildings dataset)' : ''}`,
      fetchedAt,
    };
    return pointFeature(props, r.lon, r.lat);
  });
  const kindOrder = new Map(LANDMARK_KINDS.map((k, i) => [k, i]));
  features.sort((a, b) => (b.properties.mustHaveKeys.length ? 1 : 0) - (a.properties.mustHaveKeys.length ? 1 : 0) || kindOrder.get(a.properties.kind) - kindOrder.get(b.properties.kind) || a.properties.name.localeCompare(b.properties.name, 'en') || (a.id < b.id ? -1 : 1));
  return { features, merges, dropped, mustHave, missingInLandmarkData: [...missingKeys], supplementedFromBuildings };
}
