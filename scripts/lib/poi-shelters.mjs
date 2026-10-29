/**
 * poi-shelters.mjs — emergency-shelter CANDIDATES (DATA-BUILD-POI; ARCHITECTURE §5.5 shelters).
 *
 * These are REAL buildings/sites from OpenStreetMap that are SUITABLE as shelters. They are NOT officially
 * designated cyclone/flood shelters: `designation` is 'osm-shelter' / 'osm-assembly-point' only when OSM tags the
 * object as amenity=shelter / emergency=shelter / emergency=assembly_point, otherwise 'candidate'.
 *
 * Selection (deterministic):
 *  1. ALL amenity=shelter, emergency=shelter and emergency=assembly_point objects (if on land).
 *  2. Candidates: schools, colleges/universities, community centres/halls, town halls, stadiums/sports centres,
 *     government/civic/public buildings, and LARGE places of worship (built area ≥ 600 m²). They must be named
 *     and have a footprint (their own outline, or the raw OSM building containing a mapped node) with ≥ 150 m²
 *     of built area.
 *  3. Rejected when not on dry land: DEM elevation ≤ 0.5 m (sea / sea level), inside an OSM water polygon
 *     (raw 'water' dataset: lakes, ponds, tanks, riverbanks, wetlands), or — when present at build time — on a
 *     sea / inland-water cell of terrain/surface_mask.bin or inside sea.geojson.
 *  4. Score = kind weight + log2(built area / 350 m²) (clamped −2…+3) + 0.7 if multi-storey + elevation bonus
 *     (≥ 10 m +1, ≥ 5 m +0.5, < 2 m −1). Greedy pick by score with minimum spacing (250 m in regions.core,
 *     600 m outside) for spatial spread, up to 140; spacing/area thresholds relax stepwise until ≥ 80 total and
 *     ≥ 60 inside regions.core.
 *
 * Capacity (ESTIMATED, `capacityEst`): usable floor area ÷ space per person, rounded to 10, capped at 5 000.
 *   usable floor area = built area × floors × 0.75 (walls, circulation, fixed furniture)
 *   built area        = the building footprint; for a SITE outline (campus polygon without building tag,
 *                       > 2 500 m²) the summed footprints of the raw OSM buildings inside it, or — when none
 *                       are mapped — 25 % of the site area (stated in capacityBasis)
 *   floors            = OSM building:levels (capped at 4) else 1
 *   space per person  = 3.5 m² (schools, colleges, offices: furnished rooms) · 2.5 m² (halls, places of
 *                       worship, stadiums, shelters: open floor) — inside the 2.5–4 m² band of §5.5.
 * `elevM` = DEM elevation (bilinear) at the shelter point (ESTIMATED; SRTM ±10–16 m).
 */
import { wrapElement, commonProps, pointFeature, clean } from './poi-common.mjs';
import { round6, haversineM, inBox, buildBoundarySoup, pointInSoup, pointInRing } from './poi-geo.mjs';
import { pointInPolygonRings } from './poi-io.mjs';

const KIND_WEIGHT = { school: 3, college: 3.5, community_centre: 3.5, townhall: 3, stadium: 2.5, government: 2, place_of_worship: 1.5, shelter: 0, assembly_point: 0 };
const M2_PER_PERSON = { school: 3.5, college: 3.5, government: 3.5, townhall: 2.5, community_centre: 2.5, place_of_worship: 2.5, stadium: 2.5, shelter: 2.5, assembly_point: 2.5 };
const USABLE = 0.75;
const SITE_BUILT_FRACTION = 0.25;
const CAP = 5000;

/** shelter kind of a raw element (null = not a shelter kind) */
export function shelterKindOf(t) {
  if (t.amenity === 'shelter' || t.emergency === 'shelter') return 'shelter';
  if (t.emergency === 'assembly_point') return 'assembly_point';
  if (t.amenity === 'school') return 'school';
  if (t.amenity === 'college' || t.amenity === 'university') return 'college';
  if (t.amenity === 'community_centre' || t.building === 'hall') return 'community_centre';
  if (t.amenity === 'townhall') return 'townhall';
  if (t.leisure === 'stadium' || t.leisure === 'sports_centre') return 'stadium';
  if (t.amenity === 'place_of_worship') return 'place_of_worship';
  if (/^(civic|government|public)$/.test(t.building || '') || t.office === 'government') return 'government';
  return null;
}

/**
 * @param {{els:object[], waterEls:object[], buildings:object, dem:object, masks:object, regions:object, places:object, region:object, fetchedAt:string}} p
 */
export function buildShelters({ els, waterEls, buildings, dem, masks, regions, places, region, fetchedAt }) {
  // water soups (one per element; even-odd handles islands)
  const water = waterEls
    .map((el) => {
      const rel = el.type === 'relation' ? el : { members: [{ type: 'way', role: 'outer', geometry: el.geometry || [] }] };
      const closed = el.type !== 'way' || (el.nodes && el.nodes[0] === el.nodes[el.nodes.length - 1]);
      if (!closed) return null;
      const soup = buildBoundarySoup([rel]);
      if (soup.length < 12) return null;
      let w = Infinity;
      let s = Infinity;
      let e = -Infinity;
      let n = -Infinity;
      for (let i = 0; i < soup.length; i += 2) {
        if (soup[i] < w) w = soup[i];
        if (soup[i] > e) e = soup[i];
        if (soup[i + 1] < s) s = soup[i + 1];
        if (soup[i + 1] > n) n = soup[i + 1];
      }
      return { id: `${el.type[0]}${el.id}`, soup, bbox: [w, s, e, n], tags: el.tags || {} };
    })
    .filter(Boolean);
  const inWater = (lon, lat) => {
    for (const wv of water) {
      const [w, s, e, n] = wv.bbox;
      if (lon < w || lon > e || lat < s || lat > n) continue;
      if (pointInSoup(lon, lat, wv.soup)) return wv;
    }
    return null;
  };

  const rejected = [];
  const pool = [];
  const stats = { raw: els.length, notShelterKind: 0 };
  for (const el of els) {
    const t = el.tags || {};
    const kind = shelterKindOf(t);
    if (!kind) {
      stats.notShelterKind++;
      continue;
    }
    const r = wrapElement(el, buildings);
    r.kind = kind;
    r.mandatory = kind === 'shelter' || kind === 'assembly_point';
    // built area + footprint kind
    const ownRing = !!r.geom.ring;
    const isSite = ownRing && !(t.building && t.building !== 'no') && r.geom.areaM2 > 2500;
    r.footprintKind = r.footprintRing ? (isSite ? 'site' : 'building') : null;
    let built = 0;
    let floorArea = 0;
    let basisArea = '';
    if (r.footprintRing && !isSite) {
      built = r.footprintArea;
      const floors = Math.min(4, r.levels || 1);
      floorArea = built * floors;
      basisArea = `building footprint ${Math.round(built)} m² × ${floors} floor${floors > 1 ? 's' : ''}${r.levels ? ' (OSM building:levels)' : ' (no levels tag: 1 assumed)'}`;
      r.floors = floors;
    } else if (isSite) {
      const inside = buildings.builtAreaInside(r.geom.ring);
      if (inside.count > 0) {
        built = inside.areaM2;
        floorArea = inside.floorAreaM2;
        basisArea = `${inside.count} OSM building footprint(s) inside the site outline: ${Math.round(built)} m² (floor area ${Math.round(floorArea)} m² using building:levels where tagged)`;
      } else {
        built = r.geom.areaM2 * SITE_BUILT_FRACTION;
        floorArea = built;
        basisArea = `no buildings mapped inside the ${Math.round(r.geom.areaM2)} m² site outline${buildings.inCoverage(r.lon, r.lat) ? '' : ' (outside the building-data coverage)'}: ${SITE_BUILT_FRACTION * 100} % assumed built = ${Math.round(built)} m², 1 floor`;
      }
      r.floors = null;
    }
    r.builtArea = built;
    r.floorArea = floorArea;
    r.basisArea = basisArea;
    // dry-land checks
    const elev = dem.sample(r.lon, r.lat);
    r.elevM = Number.isFinite(elev) ? Math.round(elev * 10) / 10 : null;
    let reject = null;
    if (!inBox(r.lon, r.lat, regions.sim)) reject = 'outside regions.sim';
    else if (!(elev > 0.5)) reject = `DEM elevation ${Number.isFinite(elev) ? elev.toFixed(1) : 'n/a'} m ≤ 0.5 m (sea / sea level)`;
    else if (masks.surface && masks.surface(r.lon, r.lat) !== 0) reject = `surface_mask cell = ${masks.surface(r.lon, r.lat)} (not land)`;
    else if (masks.seaPolys && masks.seaPolys.some((p) => pointInPolygonRings(r.lon, r.lat, p))) reject = 'inside sea.geojson';
    else {
      const wv = inWater(r.lon, r.lat);
      if (wv) reject = `inside OSM water polygon ${wv.id} (${wv.tags.natural || wv.tags.water || wv.tags.waterway || wv.tags.landuse || 'water'})`;
    }
    if (reject) {
      rejected.push({ osmId: r.id, name: r.name, kind, reason: reject });
      continue;
    }
    r.inCore = inBox(r.lon, r.lat, regions.core);
    const area = Math.max(built, 1);
    let score = KIND_WEIGHT[kind] + Math.max(-2, Math.min(3, Math.log2(area / 350))) + ((r.levels || 0) >= 2 ? 0.7 : 0);
    if (r.elevM >= 10) score += 1;
    else if (r.elevM >= 5) score += 0.5;
    else if (r.elevM < 2) score -= 1;
    r.score = score;
    pool.push(r);
  }

  const eligible = (r, minBuilt) => r.mandatory || (r.name && r.builtArea >= minBuilt && (r.kind !== 'place_of_worship' || r.builtArea >= 600));
  const steps = [
    { coreSpacing: 250, outerSpacing: 600, minBuilt: 350 },
    { coreSpacing: 200, outerSpacing: 450, minBuilt: 250 },
    { coreSpacing: 150, outerSpacing: 350, minBuilt: 150 },
  ];
  let chosen = [];
  let used = null;
  for (const st of steps) {
    chosen = pool.filter((r) => r.mandatory);
    const cands = pool.filter((r) => !r.mandatory && eligible(r, st.minBuilt)).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    for (const c of cands) {
      if (chosen.length >= 140) break;
      const spacing = c.inCore ? st.coreSpacing : st.outerSpacing;
      if (chosen.some((s) => !s.mandatory && haversineM(s.lon, s.lat, c.lon, c.lat) < spacing)) continue;
      chosen.push(c);
    }
    used = st;
    if (chosen.length >= 80 && chosen.filter((r) => r.inCore).length >= 60) break;
  }

  const features = chosen.map((r) => {
    const t = r.tags;
    const place = places.nearest(r.lon, r.lat);
    const m2pp = M2_PER_PERSON[r.kind];
    const raw = r.floorArea > 0 ? (r.floorArea * USABLE) / m2pp : 0;
    const capacityEst = Math.min(CAP, Math.round(raw / 10) * 10);
    const capacityBasis =
      r.floorArea > 0
        ? `ESTIMATED from footprint: ${r.basisArea}; × ${USABLE} usable ÷ ${m2pp} m²/person (${r.kind}) = ${Math.round(raw)} → ${capacityEst}${raw > CAP ? ` (capped at ${CAP})` : ''}. Not an official shelter capacity.`
        : 'No footprint in the source data (node only, no containing OSM building) — capacity not estimable (0). Not an official shelter capacity.';
    const designation = t.amenity === 'shelter' || t.emergency === 'shelter' ? 'osm-shelter' : t.emergency === 'assembly_point' ? 'osm-assembly-point' : 'candidate';
    const kindLabel = { school: 'School', college: 'College', community_centre: 'Community centre', townhall: 'Town hall', stadium: 'Stadium / sports centre', government: 'Government building', place_of_worship: 'Place of worship', shelter: 'Shelter', assembly_point: 'Assembly point' }[r.kind];
    const props = {
      ...commonProps('S-', r),
      displayName: r.name || `${kindLabel} (unnamed in OSM)${place ? ` — ${place.name}` : ''}`,
      kind: r.kind,
      osmTags: Object.fromEntries(['amenity', 'building', 'building:levels', 'leisure', 'shelter_type', 'religion', 'emergency', 'office', 'operator', 'capacity', 'isced:level', 'description'].filter((k) => t[k]).map((k) => [k, t[k]])),
      designation,
      designationNote: designation === 'candidate' ? 'Suitable real building selected by this build; NOT an officially designated shelter.' : `Tagged in OpenStreetMap as ${designation === 'osm-shelter' ? 'a shelter (amenity/emergency=shelter)' : 'an emergency assembly point'}; not verified as an official cyclone/flood shelter.`,
      capacityEst,
      capacityBasis,
      osmCapacity: clean(t.capacity) && /^\d+$/.test(clean(t.capacity)) ? Number(t.capacity) : null,
      elevM: r.elevM,
      footprintKind: r.footprintKind,
      builtAreaM2: Math.round(r.builtArea),
      floors: r.floors ?? null,
      inCore: r.inCore,
      area: place ? place.name : null,
      region: region.classify(r.lon, r.lat),
      selectionScore: Math.round(r.score * 100) / 100,
      latitude: round6(r.lat),
      longitude: round6(r.lon),
      source: `OpenStreetMap (ODbL) ${r.el.type} ${r.el.id}`,
      fetchedAt,
    };
    return pointFeature(props, r.lon, r.lat);
  });
  features.sort((a, b) => (a.properties.designation === 'candidate') - (b.properties.designation === 'candidate') || b.properties.selectionScore - a.properties.selectionScore || (a.id < b.id ? -1 : 1));
  return { features, rejected, stats: { ...stats, pool: pool.length, rejectedCount: rejected.length, selection: used }, waterPolygons: water.length };
}
