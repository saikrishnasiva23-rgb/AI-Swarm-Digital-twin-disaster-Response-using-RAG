/**
 * DATA-BUILD-BUILDINGS — OSM tag → building `type` (ARCHITECTURE 5.4 enum) and height/levels tag parsing.
 *
 * TYPE (first rule that matches wins; `typeSource` says which kind of evidence was used):
 *   1. building=<specific value> (anything except yes/true/1/no/unknown/undefined/roof-less misc) → BUILDING_TYPE map
 *      below, typeSource "osm:building" (REAL).
 *   2. building=yes (or an unmapped value) + amenity / shop / tourism / office / healthcare / religion / leisure /
 *      man_made / power / craft / historic tags on the SAME element → TAG_TYPE rules below, typeSource
 *      "osm:amenity" (REAL: an OSM attribute of the element, not a guess).
 *   3. otherwise "inferred" (ESTIMATED), in this order:
 *        0. a keyword in the element's own OSM name (NAME_HINTS: "Girls Hostel, IGMCRI" → residential, "… Temple" →
 *           religious, …);
 *        a. OSM landuse polygon (landuse.geojson, REAL) containing the footprint centroid:
 *           residential→residential, commercial|retail→commercial, industrial→industrial,
 *           institutional|military→institutional, farmland→agricultural when footprint ≥ 250 m² else residential
 *           (farm houses); other classes fall through;
 *        b. footprint size: < 15 m² → utility (kiosk/shed/meter room), ≤ 1 000 m² → residential (the bulk of
 *           untagged buildings in Puducherry's town and villages are dwellings / shop-houses), > 1 000 m² → other.
 *   Facility footprints (hospitals/shelters/facilities, see bld-facilities.mjs) may override a NON-specific type.
 *
 * HEIGHT/LEVELS tags (REAL when present and plausible):
 *   height: "12", "12 m", "12m", "12.5", "12,5", "40'" / "40 ft" (feet → m), "8;10" (max). Valid range 1–300 m.
 *   building:levels: "3", "3;4" (max), "2.5". 0 or non-numeric → treated as untagged (0 is used in OSM for roofs or
 *   mistakes on houses; it cannot carry a building height). roof:levels adds attic/roof storeys.
 *   Plausibility: a height tag giving > 10 m per tagged level on an ordinary building (not tower-like) is rejected
 *   as a tagging error (e.g. "height=88" on a 2-level house) and the levels tag is used instead; rejected ids are
 *   reported in index.json.stats.rejectedHeightTags.
 */

export const TYPES = Object.freeze([
  'residential', 'commercial', 'industrial', 'public', 'institutional', 'religious', 'education', 'healthcare',
  'utility', 'agricultural', 'other',
]);

/** building=* value → type (values not listed fall through to the tag rules) */
export const BUILDING_TYPE = Object.freeze({
  residential: 'residential', house: 'residential', apartments: 'residential', detached: 'residential',
  semidetached_house: 'residential', terrace: 'residential', bungalow: 'residential', dormitory: 'residential',
  hut: 'residential', cabin: 'residential', farm: 'residential', static_caravan: 'residential', houseboat: 'residential',
  annexe: 'residential', villa: 'residential', flats: 'residential',
  commercial: 'commercial', retail: 'commercial', office: 'commercial', hotel: 'commercial', supermarket: 'commercial',
  kiosk: 'commercial', shop: 'commercial', guest_house: 'commercial', canteen: 'commercial', restaurant: 'commercial',
  mall: 'commercial', bank: 'commercial', market: 'commercial',
  industrial: 'industrial', warehouse: 'industrial', factory: 'industrial', manufacture: 'industrial',
  hangar: 'industrial', workshop: 'industrial', depot: 'industrial',
  public: 'public', civic: 'public', train_station: 'public', transportation: 'public', townhall: 'public',
  fire_station: 'public', police: 'public', toilets: 'public', grandstand: 'public', sports_centre: 'public',
  sports_hall: 'public', stadium: 'public', community_centre: 'public', pavilion: 'public', library: 'public',
  museum: 'public', post_office: 'public', bus_station: 'public', terminal: 'public',
  government: 'institutional', military: 'institutional', barracks: 'institutional', courthouse: 'institutional',
  prison: 'institutional', administrative: 'institutional',
  religious: 'religious', temple: 'religious', church: 'religious', mosque: 'religious', cathedral: 'religious',
  chapel: 'religious', shrine: 'religious', synagogue: 'religious', monastery: 'religious', presbytery: 'religious',
  kingdom_hall: 'religious', gurudwara: 'religious',
  school: 'education', university: 'education', college: 'education', kindergarten: 'education',
  hospital: 'healthcare', clinic: 'healthcare',
  service: 'utility', garage: 'utility', garages: 'utility', roof: 'utility', shed: 'utility', water_tower: 'utility',
  transformer_tower: 'utility', carport: 'utility', bridge: 'utility', parking: 'utility', storage_tank: 'utility',
  guardhouse: 'utility', lighthouse: 'utility', tower: 'utility', digester: 'utility', pumping_station: 'utility',
  cowshed: 'agricultural', stable: 'agricultural', barn: 'agricultural', farm_auxiliary: 'agricultural',
  greenhouse: 'agricultural', sty: 'agricultural', silo: 'agricultural', glasshouse: 'agricultural',
  poultry_house: 'agricultural', slurry_tank: 'agricultural',
});

/** generic building values that do not say what the building is */
export const GENERIC_BUILDING = new Set(['yes', 'true', '1', 'unknown', 'undefined', 'building', 'construction', 'abandoned',
  'ruins', 'disused', 'no']);

const AMENITY_TYPE = {
  place_of_worship: 'religious', monastery: 'religious',
  school: 'education', college: 'education', university: 'education', kindergarten: 'education',
  language_school: 'education', music_school: 'education', driving_school: 'education', training: 'education',
  hospital: 'healthcare', clinic: 'healthcare', doctors: 'healthcare', dentist: 'healthcare', nursing_home: 'healthcare',
  health_post: 'healthcare', veterinary: 'healthcare',
  townhall: 'public', community_centre: 'public', police: 'public', fire_station: 'public', post_office: 'public',
  library: 'public', public_bath: 'public', toilets: 'public', shelter: 'public', social_facility: 'public',
  arts_centre: 'public', theatre: 'public', cinema: 'public', bus_station: 'public', ferry_terminal: 'public',
  events_venue: 'public', conference_centre: 'public', marketplace: 'commercial',
  courthouse: 'institutional', prison: 'institutional', public_building: 'institutional', ranger_station: 'institutional',
  bank: 'commercial', restaurant: 'commercial', cafe: 'commercial', fast_food: 'commercial', bar: 'commercial',
  pub: 'commercial', fuel: 'commercial', pharmacy: 'commercial', atm: 'commercial', ice_cream: 'commercial',
  food_court: 'commercial', car_wash: 'commercial', vehicle_inspection: 'commercial', nightclub: 'commercial',
  parking: 'utility', waste_transfer_station: 'utility', recycling: 'utility', water_point: 'utility',
};
const OFFICE_TYPE = { government: 'institutional', administrative: 'institutional', diplomatic: 'institutional',
  educational_institution: 'education', research: 'education', university: 'education', police: 'public',
  religion: 'religious', water_utility: 'utility', energy_supplier: 'utility', telecommunication: 'utility' };
const LEISURE_TYPE = { sports_centre: 'public', stadium: 'public', sports_hall: 'public', fitness_centre: 'commercial',
  swimming_pool: 'public', ice_rink: 'public' };
const TOURISM_TYPE = { museum: 'public', gallery: 'public', information: 'public' };
const MANMADE_TYPE = { water_tower: 'utility', water_works: 'utility', wastewater_plant: 'utility', works: 'industrial',
  lighthouse: 'utility', tower: 'utility', pumping_station: 'utility', storage_tank: 'utility', silo: 'agricultural' };

/**
 * Type from the element's own OSM tags (rules 1 and 2), or null when only inference is possible.
 * @param {Object<string,string>} tags
 * @returns {{type:string, typeSource:'osm:building'|'osm:amenity'}|null}
 */
export function typeFromTags(tags) {
  const b = String(tags.building || '').trim().toLowerCase().split(';')[0].trim();
  if (b && !GENERIC_BUILDING.has(b) && BUILDING_TYPE[b]) return { type: BUILDING_TYPE[b], typeSource: 'osm:building' };
  const a = tags.amenity;
  if (a && AMENITY_TYPE[a]) return { type: AMENITY_TYPE[a], typeSource: 'osm:amenity' };
  if (tags.healthcare) return { type: 'healthcare', typeSource: 'osm:amenity' };
  if (tags.religion && (!a || a === 'place_of_worship')) return { type: 'religious', typeSource: 'osm:amenity' };
  if (tags.shop) return { type: 'commercial', typeSource: 'osm:amenity' };
  if (tags.office) return { type: OFFICE_TYPE[tags.office] || (tags.government ? 'institutional' : 'commercial'), typeSource: 'osm:amenity' };
  if (tags.government) return { type: 'institutional', typeSource: 'osm:amenity' };
  if (tags.tourism) {
    return { type: TOURISM_TYPE[tags.tourism] || 'commercial', typeSource: 'osm:amenity' };
  }
  if (tags.leisure && LEISURE_TYPE[tags.leisure]) return { type: LEISURE_TYPE[tags.leisure], typeSource: 'osm:amenity' };
  if (tags.man_made && MANMADE_TYPE[tags.man_made]) return { type: MANMADE_TYPE[tags.man_made], typeSource: 'osm:amenity' };
  if (tags.power) return { type: 'utility', typeSource: 'osm:amenity' };
  if (tags.craft) return { type: 'industrial', typeSource: 'osm:amenity' };
  if (tags.military) return { type: 'institutional', typeSource: 'osm:amenity' };
  if (tags.historic && /monument|memorial|castle|fort|ruins/.test(tags.historic)) return { type: 'public', typeSource: 'osm:amenity' };
  if (tags.amenity) return { type: 'other', typeSource: 'osm:amenity' };
  return null;
}

/**
 * Name keywords (OSM `name` of the element, REAL) used ONLY when no tag gives the type; result typeSource 'inferred'.
 * First matching rule wins.
 */
export const NAME_HINTS = Object.freeze([
  ['commercial', /\b(guest ?house|hotel|lodge|resort|restaurant|showroom|supermarket|shopping|stores?|mart|bank)\b/i],
  ['healthcare', /\b(hospital|clinic|dispensary|maternity|nursing home|health (centre|center)|medical cent(re|er))\b/i],
  ['residential', /\b(hostel|quarters|residence|residency|apartments?|flats|villa|bungalow|dormitory)\b/i],
  ['education', /\b(school|college|academic|university|institute|library|laboratory|lecture|class ?rooms?)\b/i],
  ['religious', /\b(temple|church|mosque|masjid|koil|kovil|chapel|shrine|mandir)\b/i],
  ['institutional', /\b(office|department|directorate|secretariat|collectorate|court|administrative)\b/i],
  ['public', /\b(auditorium|community hall|stadium|police|fire station|post office|town hall|bus stand)\b/i],
]);

/**
 * Type hinted by a building's own OSM name (null when no keyword matches).
 * @param {string|null|undefined} name
 */
export function typeFromName(name) {
  if (!name) return null;
  for (const [type, re] of NAME_HINTS) if (re.test(name)) return type;
  return null;
}

/** Inference constants (documented in index.json.heightModel.typeInference) */
export const TYPE_INFERENCE = Object.freeze({
  nameHints: NAME_HINTS.map(([t, re]) => `${t}: ${re.source}`),
  landuse: { residential: 'residential', commercial: 'commercial', retail: 'commercial', industrial: 'industrial',
    institutional: 'institutional', military: 'institutional', farmland: 'agricultural|residential<250m2' },
  farmlandHouseMaxM2: 250,
  tinyUtilityMaxM2: 15,
  residentialMaxM2: 1000,
  rule: 'name keyword of the element (nameHints) → type; else landuse polygon at centroid (REAL OSM landuse) → class map; else footprint < 15 m² utility, ≤ 1000 m² residential, larger other',
});

/**
 * Inferred type (rule 3).
 * @param {number} areaM2
 * @param {string|null} landuseClass class of the landuse polygon containing the centroid
 * @returns {string}
 */
export function inferType(areaM2, landuseClass) {
  const m = landuseClass ? TYPE_INFERENCE.landuse[landuseClass] : null;
  if (m === 'agricultural|residential<250m2') return areaM2 >= TYPE_INFERENCE.farmlandHouseMaxM2 ? 'agricultural' : 'residential';
  if (m) return m;
  if (areaM2 < TYPE_INFERENCE.tinyUtilityMaxM2) return 'utility';
  if (areaM2 <= TYPE_INFERENCE.residentialMaxM2) return 'residential';
  return 'other';
}

/**
 * Parse an OSM height value to metres (null when absent/unparsable/out of 1–300 m).
 * @param {string|undefined} v
 * @returns {number|null}
 */
export function parseHeightM(v) {
  if (v === undefined || v === null) return null;
  const parts = String(v).split(';').map((s) => s.trim()).filter(Boolean);
  let best = null;
  for (const p0 of parts) {
    const p = p0.replace(',', '.').toLowerCase();
    let m = p.match(/^(-?\d+(?:\.\d+)?)\s*(m|meters?|metres?)?$/);
    let val = null;
    if (m) val = parseFloat(m[1]);
    else if ((m = p.match(/^(\d+(?:\.\d+)?)\s*(ft|feet|')$/))) val = parseFloat(m[1]) * 0.3048;
    else if ((m = p.match(/^(\d+)'\s*(\d+(?:\.\d+)?)"?$/))) val = (parseFloat(m[1]) * 12 + parseFloat(m[2])) * 0.0254;
    if (val !== null && Number.isFinite(val) && val >= 1 && val <= 300) best = best === null ? val : Math.max(best, val);
  }
  return best;
}

/**
 * Parse building:levels / roof:levels (max of ';' list); null when absent, unparsable, ≤ 0 or > 200.
 * @param {string|undefined} v
 * @returns {number|null}
 */
export function parseLevels(v) {
  if (v === undefined || v === null) return null;
  let best = null;
  for (const p of String(v).split(';')) {
    const s = p.trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) continue;
    const n = parseFloat(s);
    if (n > 0 && n <= 200) best = best === null ? n : Math.max(best, n);
  }
  return best;
}

/** building values / tags for which a tall height per level is legitimate */
export function isTowerLike(tags) {
  const b = String(tags.building || '').toLowerCase();
  return !!(tags.man_made || /tower|lighthouse|church|cathedral|temple|mosque|chapel|hangar|grandstand|silo|water_tower|stadium/.test(b)
    || tags.amenity === 'place_of_worship' || tags['tower:type']);
}
