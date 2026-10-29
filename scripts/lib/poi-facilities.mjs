/**
 * poi-facilities.mjs — "Emergency / public facilities" dataset (DATA-BUILD-POI; ARCHITECTURE §5.5 facilities).
 *
 * Source: raw OSM 'facilities' dataset (+ amenity=townhall elements of the raw 'shelters' dataset, since town
 * halls are civic offices). Kinds (exact §5.5 enum) and the "named or significant" filter:
 *   fire_station, police, ambulance_station, disaster_management   — ALL (named or not; life-safety relevant)
 *   airport (aerodrome; a terminal inside it is merged), railway_station, bus_station, port (ferry terminal,
 *   landuse=port, harbour, pier), helipad, lighthouse, water_works (water works + wastewater plants)
 *                                                                   — ALL (few, significant infrastructure)
 *   government_office (office=government|administrative, building=government, amenity=townhall) — NAMED only,
 *                     minus ration/fair-price shops and other named non-offices (NOT_AN_OFFICE), Anganwadi
 *                     child-care centres, and amenity=townhall objects whose name is not a civic hall (private
 *                     marriage halls / hotels); PLUS seat-of-government buildings that OSM maps only as named
 *                     buildings (SEAT_BUILDINGS: Raj Nivas = "Palais du Governeur"; Secretariat / Collectorate if any)
 *   water_works       — minus objects whose name is a place of worship (name contradicts the tag)
 *   power_substation (power=substation|plant) — named, or voltage ≥ 110 kV, or plant, or footprint ≥ 2 000 m²
 *   telecom (named man_made=tower with tower:type=communication) — named only
 * Not included: hospitals / emergency=yes hospital objects (they are in hospitals.geojson), emergency-ward
 * entrances (attached to hospitals), emergency=water_tank ponds, water towers, fuel stations (outside the
 * facility list of this build; available in the raw cache if a later layer needs them).
 * disaster_management covers objects tagged/named for disaster management or emergency operations and the
 * OSM lifeguard posts (subKind 'lifeguard_post').
 * Same-kind duplicates (node + building outline of one site, e.g. the fire station mapped twice) are merged.
 * `name` is always the OSM name (REAL); `displayName` picks the facility's segment of a ';'-joined OSM name
 * ("Pondicherry Fire Department;Villa Labourdonna's Guest House" → "Pondicherry Fire Department"), the common name
 * of a seat building, or "<Kind> (unnamed in OSM) — <nearest place>".
 */
import { wrapElement, commonProps, pointFeature, dedupeByKind, clean } from './poi-common.mjs';
import { round6 } from './poi-geo.mjs';

export const FACILITY_KINDS = [
  'fire_station', 'police', 'ambulance_station', 'government_office', 'disaster_management', 'airport', 'railway_station',
  'bus_station', 'port', 'helipad', 'lighthouse', 'power_substation', 'water_works', 'telecom', 'fuel',
];

/** kind + subKind of a raw element, or null when it is not a facility of this dataset. */
export function facilityKindOf(t) {
  const name = t.name || '';
  if (t.amenity === 'hospital' || t.healthcare) return null;
  if (t.emergency === 'emergency_ward_entrance') return null;
  if (t.amenity === 'fire_station') return { kind: 'fire_station' };
  if (t.amenity === 'police') return { kind: 'police' };
  if (t.amenity === 'ambulance_station' || t.emergency === 'ambulance_station') return { kind: 'ambulance_station' };
  if (t.emergency === 'lifeguard' || t.emergency === 'lifeguard_base' || t.emergency === 'lifeguard_tower') return { kind: 'disaster_management', subKind: 'lifeguard_post' };
  if (/disaster|emergency operation|emergency response|control room|eoc\b/i.test(name)) return { kind: 'disaster_management', subKind: 'disaster_management_office' };
  if (t.aeroway === 'aerodrome') return { kind: 'airport' };
  if (t.aeroway === 'terminal') return { kind: 'airport', subKind: 'terminal' };
  if (t.aeroway === 'helipad') return { kind: 'helipad' };
  if (t.railway === 'station') return { kind: 'railway_station' };
  if (t.amenity === 'bus_station') return { kind: 'bus_station' };
  if (t.amenity === 'ferry_terminal' || t.landuse === 'port' || t.harbour || t.man_made === 'harbour' || t.man_made === 'pier') return { kind: 'port', subKind: t.man_made === 'pier' ? 'pier' : t.amenity === 'ferry_terminal' ? 'ferry_terminal' : 'harbour' };
  if (t.man_made === 'lighthouse' || t.building === 'lighthouse') return { kind: 'lighthouse' };
  if (t.man_made === 'water_works' || t.man_made === 'wastewater_plant') return { kind: 'water_works', subKind: t.man_made };
  if (t.power === 'substation' || t.power === 'plant') return { kind: 'power_substation', subKind: t.power };
  if (t.man_made === 'tower' && /communication|telecom|radio|tv/i.test(t['tower:type'] || '')) return { kind: 'telecom' };
  if (t.office === 'government' || t.office === 'administrative' || t.building === 'government' || t.amenity === 'townhall') return { kind: 'government_office', subKind: t.amenity === 'townhall' ? 'townhall' : null };
  return null;
}

/**
 * Named objects that are NOT significant offices although tagged office=government (documented, reported under
 * `skipped`): public-distribution retail outlets (ration / fair-price shops — shops, not offices), a lawyer's
 * office named "Advocate", an "Electricity post" (a pole). And objects whose name contradicts the tag (a temple
 * name on man_made=water_works) — kept out rather than guessed.
 */
const NOT_AN_OFFICE = /ration shop|fair price shop|நியாயவிலை கடை|^advocate$|^electricity post$/i;
/** Anganwadi = ICDS child-care / nutrition centres (tagged office=government in OSM): care centres, not offices. */
const ANGANWADI = /angan\s?[wv]adi|அங்கன்வாடி/i;
/**
 * amenity=townhall is also used in OSM for private marriage halls / hotels ("Annamalai Annapoorani Mahal",
 * "Bliss In"); only CIVIC town halls (name says so) are government offices — the others stay shelter candidates.
 */
const CIVIC_HALL = /town ?hall|h[oô]tel de ville|mairie|municipal|commune|panchayat|corporation|council|assembly|collectorate|secretariat/i;
const WORSHIP_NAME = /கோயில்|\btemple\b|\bkovil\b|\bkoil\b|\bchurch\b|\bmosque\b/i;

/** null when significant, else the documented reason it is skipped (reported under `skipped`). */
function notSignificantReason(r) {
  const t = r.tags;
  switch (r.kind) {
    case 'government_office':
      if (!r.name) return 'government_office: unnamed / not significant';
      if (NOT_AN_OFFICE.test(r.name)) return 'government_office: not an office (retail ration/fair-price shop, lawyer, pole)';
      if (ANGANWADI.test(r.name)) return 'government_office: Anganwadi (ICDS child-care centre, not an office)';
      if (r.subKind === 'townhall' && !CIVIC_HALL.test(`${r.name} ${t['name:en'] || ''} ${t['name:fr'] || ''}`)) return 'government_office: amenity=townhall on a private hall / hotel (name is not a civic office)';
      return null;
    case 'water_works':
      return r.name && WORSHIP_NAME.test(r.name) ? 'water_works: name contradicts the tag (place-of-worship name)' : null;
    case 'telecom':
      return r.name ? null : 'telecom: unnamed / not significant';
    case 'power_substation': {
      const v = Math.max(0, ...String(t.voltage || '').split(';').map((x) => Number(x) || 0));
      return r.name || v >= 110000 || t.power === 'plant' || (r.geom.areaM2 || 0) >= 2000 ? null : 'power_substation: unnamed / not significant';
    }
    default:
      return null;
  }
}

/**
 * Seat-of-government buildings mapped in OSM only as NAMED BUILDINGS (raw 'buildings' dataset), not as office
 * POIs: Raj Nivas is the building "Palais du Governeur" (name:en "Governor's Residence"). Matched by name; the
 * OSM name stays `name` (REAL), the common name goes to displayName.
 */
const SEAT_BUILDINGS = [
  { re: /raj nivas|raj bhavan|palais du gouv?erneur|governor'?s residence/i, subKind: 'governor_residence', displayName: "Raj Nivas (Governor's Residence)" },
  { re: /\bsecretariat\b/i, subKind: 'secretariat', displayName: null },
  { re: /\bcollectorate\b/i, subKind: 'collectorate', displayName: null },
];

/** OSM joins several names with ';' — show the segment that names the facility kind (else the first). */
const KIND_WORD = {
  fire_station: /fire/i, police: /police|\bps\b/i, government_office: /office|department|directorate|collector|assembly|ministry|board|bhavan/i,
  power_substation: /substation|switch ?yard|power/i, water_works: /water|sewage|pump/i,
};
function displayNameOf(name, kind) {
  if (!name || !name.includes(';')) return name;
  const parts = name.split(';').map((s) => s.trim()).filter(Boolean);
  const re = KIND_WORD[kind];
  return (re && parts.find((p) => re.test(p))) || parts[0];
}

const KIND_LABEL = {
  fire_station: 'Fire station', police: 'Police station', ambulance_station: 'Ambulance station', government_office: 'Government office',
  disaster_management: 'Disaster management', airport: 'Airport', railway_station: 'Railway station', bus_station: 'Bus station',
  port: 'Port / harbour', helipad: 'Helipad', lighthouse: 'Lighthouse', power_substation: 'Power substation', water_works: 'Water works',
  telecom: 'Telecom tower', fuel: 'Fuel station',
};

/**
 * @param {{facilityEls:object[], townhallEls:object[], buildings:object, places:object, region:object, dem:object, fetchedAt:string}} p
 */
export function buildFacilities({ facilityEls, townhallEls, buildingEls = [], buildings, places, region, dem, fetchedAt }) {
  const recs = [];
  const skipped = {};
  const seatBuildings = [];
  for (const el of buildingEls) {
    const t = el.tags || {};
    const names = [t.name, t['name:en'], t['name:fr'], t.official_name].filter(Boolean);
    const seat = names.length ? SEAT_BUILDINGS.find((s) => names.some((n) => s.re.test(n))) : null;
    if (!seat) continue;
    const r = wrapElement(el, null);
    r.kind = 'government_office';
    r.subKind = seat.subKind;
    r.displayOverride = seat.displayName;
    r.fromBuildings = true;
    seatBuildings.push(r.id);
    recs.push(r);
  }
  for (const el of [...facilityEls, ...townhallEls]) {
    const k = facilityKindOf(el.tags || {});
    if (!k) {
      const why = el.tags && el.tags.amenity === 'hospital' ? 'hospital (hospitals.geojson)' : el.tags && el.tags.emergency === 'emergency_ward_entrance' ? 'emergency-ward entrance (attached to hospital)' : el.tags && el.tags.emergency === 'water_tank' ? 'emergency water tank / pond' : el.tags && el.tags.amenity === 'fuel' ? 'fuel station (not in this build)' : el.tags && el.tags.man_made === 'water_tower' ? 'water tower (not in this build)' : 'not a facility kind of this dataset';
      skipped[why] = (skipped[why] || 0) + 1;
      continue;
    }
    const r = wrapElement(el, buildings);
    r.kind = k.kind;
    r.subKind = k.subKind || null;
    const why = notSignificantReason(r);
    if (why) {
      skipped[why] = (skipped[why] || 0) + 1;
      continue;
    }
    recs.push(r);
  }
  // terminal → airport
  const rank = (r) => (r.name ? 2 : 0) + (r.subKind === 'terminal' ? -1 : 0) + (r.geom.ring ? 1 : 0) + Object.keys(r.tags).length * 0.01;
  const { kept, merges } = dedupeByKind(recs, { nameRadius: 250, unnamedRadius: 250, rank });
  const features = kept.map((r) => {
    const place = places.nearest(r.lon, r.lat);
    const elev = dem.sample(r.lon, r.lat);
    const props = {
      ...commonProps('F-', r),
      displayName: r.displayOverride || displayNameOf(r.name, r.kind) || `${r.subKind === 'lifeguard_post' ? 'Lifeguard post' : KIND_LABEL[r.kind]} (unnamed in OSM)${place ? ` — ${place.name}` : ''}`,
      kind: r.kind,
      subKind: r.subKind,
      operator: clean(r.tags.operator),
      osmTags: Object.fromEntries(['amenity', 'emergency', 'office', 'government', 'aeroway', 'railway', 'man_made', 'power', 'voltage', 'harbour', 'operator', 'building', 'tower:type', 'lifeguard'].filter((k) => r.tags[k]).map((k) => [k, r.tags[k]])),
      osmIdsMerged: r.mergedIds || [r.id],
      area: place ? place.name : null,
      region: region.classify(r.lon, r.lat),
      elevM: Number.isFinite(elev) ? Math.round(elev * 10) / 10 : null,
      verification: 'REAL (OSM-tagged)',
      latitude: round6(r.lat),
      longitude: round6(r.lon),
      source: `OpenStreetMap (ODbL) ${r.el.type} ${r.el.id}${r.fromBuildings ? ' (named building, raw buildings dataset)' : ''}`,
      fetchedAt,
    };
    return pointFeature(props, r.lon, r.lat);
  });
  const kindOrder = new Map(FACILITY_KINDS.map((k, i) => [k, i]));
  features.sort((a, b) => kindOrder.get(a.properties.kind) - kindOrder.get(b.properties.kind) || a.properties.displayName.localeCompare(b.properties.displayName, 'en') || (a.id < b.id ? -1 : 1));
  return { features, merges, skipped, seatBuildings };
}
