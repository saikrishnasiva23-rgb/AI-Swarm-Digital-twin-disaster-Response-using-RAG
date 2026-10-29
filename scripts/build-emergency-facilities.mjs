#!/usr/bin/env node
/**
 * build-emergency-facilities.mjs — the ONE central disaster-response facility dataset
 * (docs/REQUIREMENTS_FACILITIES_FOUR_CATEGORIES.md, ARCHITECTURE section 24).
 *
 * Output: public/geographic_data/emergency_facilities.geojson — exactly four categories:
 *   hospital  (BLUE)   every human-health facility of hospitals.geojson (hospitals, medical colleges, CHC/PHC/sub-centres, clinics…)
 *   fire      (RED)    fire stations / fire control rooms
 *   rescue    (GREEN)  rescue agents / helpers: police stations (first responders), lifeguard posts, coast guard,
 *                      emergency-operation / disaster-management offices, ambulance bases, Red Cross
 *   shelter   (ORANGE) relief homes / shelters: OSM shelters (not bus/picnic), assembly points, and suitable real relief locations
 * Inputs (all REAL, already baked from OpenStreetMap): hospitals.geojson, facilities.geojson, shelters.geojson (POI build),
 * plus raw OSM (data-raw/overpass) for objects the POI build does not keep (lifeguard posts, coast guard, Red Cross, ambulance).
 * Nothing is invented: every feature carries its OSM id; no coordinates are synthesised.
 * Colour is NOT stored per feature — it comes only from src/config/facilityCategories.js (category -> colour).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEO = path.join(ROOT, 'public', 'geographic_data');
const RAW = path.join(ROOT, 'data-raw', 'overpass');
const REPORTS = path.join(ROOT, 'data-raw', 'reports');
const region = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'region.json'), 'utf8'));
const SIM = region.regions.sim;

const readGeo = (f) => JSON.parse(fs.readFileSync(path.join(GEO, f), 'utf8')).features;
const inSim = (lon, lat) => lon >= SIM.west && lon <= SIM.east && lat >= SIM.south && lat <= SIM.north;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const clean = (v) => (v === undefined || v === '' ? null : v);

const features = [];
const report = { generatedAt: new Date().toISOString(), counts: {}, excluded: [], sources: {} };

function add(category, p) {
  const lon = Number(p.longitude);
  const lat = Number(p.latitude);
  features.push({
    type: 'Feature',
    id: p.id,
    geometry: { type: 'Point', coordinates: [r6(lon), r6(lat)] },
    properties: {
      id: p.id,
      name: p.name,
      category,
      latitude: r6(lat),
      longitude: r6(lon),
      address: clean(p.address),
      type: p.type,
      description: p.description,
      status: p.status || 'listed as operating in source',
      capacity: p.capacity ?? null,
      capacityBasis: p.capacityBasis ?? null,
      ownership: p.ownership ?? null,
      featured: !!p.featured,
      region: p.region ?? null,
      area: p.area ?? null,
      source: p.source,
      sources: p.sources || [{ name: 'OpenStreetMap (ODbL)', url: `https://www.openstreetmap.org/${osmPath(p.osmId)}` }],
      locationPrecision: p.locationPrecision || 'exact',
      osmIds: p.osmIds || (p.osmId ? [p.osmId] : []),
    },
  });
}
function osmPath(osmId) {
  if (!osmId) return '';
  const t = { n: 'node', w: 'way', r: 'relation' }[osmId[0]];
  return `${t}/${osmId.slice(1)}`;
}

// ── HOSPITALS: every medical facility of the complete POI dataset ───────────────────────────────
const TYPE_LABEL = {
  medical_college_hospital: 'Medical college hospital', general_hospital: 'General hospital', women_children_hospital: "Women & children's hospital",
  eye_hospital: 'Eye hospital', maternity_home: 'Maternity home', chc: 'Community Health Centre (CHC)', esi: 'ESI facility',
  specialty_hospital: 'Specialty hospital', nursing_home: 'Nursing home', dental_hospital: 'Dental hospital', clinic: 'Clinic',
  other: 'Medical facility', doctors: "Doctors' practice", phc: 'Primary Health Centre (PHC)', sub_centre: 'Health sub-centre',
};
for (const f of readGeo('hospitals.geojson')) {
  const p = f.properties;
  const emerg = p.emergency === 'yes' || p.emergencyAccess === 'open'
    ? 'Emergency department listed in source (OSM emergency=yes).'
    : p.emergency === 'no' ? 'No emergency department according to source.' : 'Emergency capability not stated in source.';
  const role = ['medical_college_hospital', 'general_hospital', 'women_children_hospital'].includes(p.facilityType)
    ? 'Major receiving hospital for casualties.' : ['phc', 'chc', 'sub_centre', 'esi'].includes(p.facilityType)
      ? 'Primary care / first aid and triage point.' : 'Medical facility for treatment and first aid.';
  add('hospital', {
    id: `hospital_${p.osmId}`, osmId: p.osmId, osmIds: p.osmIdsMerged && p.osmIdsMerged.length ? p.osmIdsMerged : [p.osmId],
    name: p.name, latitude: p.latitude, longitude: p.longitude, address: p.address,
    type: TYPE_LABEL[p.facilityType] || 'Medical facility',
    description: `${role} ${emerg}`,
    ownership: p.ownership, featured: p.tier === 'major', region: p.region, area: p.area,
    source: p.source || `OpenStreetMap ${p.osmId}`,
  });
}

// ── FIRE + RESCUE from the POI facilities dataset ───────────────────────────────────────────────
for (const f of readGeo('facilities.geojson')) {
  const p = f.properties;
  // OSM sometimes joins several names with ';' (e.g. "Pondicherry Fire Department;Villa Labourdonnais Guest House") — keep the first
  const firstName = String(p.displayName || p.name || '').split(';')[0].trim();
  const base = { osmId: p.osmId, osmIds: p.osmIdsMerged && p.osmIdsMerged.length ? p.osmIdsMerged : [p.osmId], name: firstName,
    latitude: p.latitude, longitude: p.longitude, address: p.address, region: p.region, area: p.area, source: p.source || `OpenStreetMap ${p.osmId}` };
  if (p.kind === 'fire_station') {
    add('fire', { ...base, id: `fire_${p.osmId}`, type: /control room/i.test(base.name) ? 'Fire control room' : 'Fire station',
      description: 'Fire & rescue response: fire fighting, rescue from collapsed/flooded buildings, water pumping.' });
  } else if (p.kind === 'police') {
    add('rescue', { ...base, id: `rescue_${p.osmId}`, type: 'Police station (first responder)',
      description: 'First responders for evacuation, traffic control, search and rescue support and public safety.' });
  } else if (p.kind === 'disaster_management') {
    const lifeguard = /lifeguard/i.test(`${base.name} ${p.subKind || ''} ${JSON.stringify(p.osmTags || {})}`);
    add('rescue', lifeguard
      ? { ...base, id: `rescue_${p.osmId}`, type: 'Lifeguard post', description: 'Beach lifeguards: water rescue and first response along the coast.' }
      : { ...base, id: `rescue_${p.osmId}`, type: 'Emergency operations / rescue coordination', description: 'Coordinates rescue teams, evacuation orders and relief during disasters.' });
  }
}

// ── RESCUE extras straight from raw OSM (not kept by the POI build) ──────────────────────────────
const rawFiles = fs.readdirSync(RAW).filter((f) => f.endsWith('.json') && /^(facilities|landmarks|shelters|hospitals)__/.test(f));
const seenRaw = new Set();
const center = (e) => (e.center ? [e.center.lon, e.center.lat] : e.lat !== undefined ? [e.lon, e.lat]
  : e.geometry && e.geometry.length ? [e.geometry.reduce((s, g) => s + g.lon, 0) / e.geometry.length, e.geometry.reduce((s, g) => s + g.lat, 0) / e.geometry.length] : null);
for (const file of rawFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(RAW, file), 'utf8'));
  for (const e of j.elements || []) {
    const t = e.tags || {};
    const osmId = e.type[0] + e.id;
    if (seenRaw.has(osmId)) continue;
    const c = center(e);
    if (!c || !inSim(c[0], c[1])) continue;
    let type = null; let description = null;
    if (t.emergency === 'lifeguard' || t.emergency === 'lifeguard_base' || t.emergency === 'lifeguard_tower') { type = 'Lifeguard post'; description = 'Beach lifeguards: water rescue and first response along the coast.'; }
    else if (/coast\s*guard/i.test(t.name || '')) { type = 'Coast Guard'; description = 'Maritime search and rescue.'; }
    else if (t.amenity === 'ambulance_station' || t.emergency === 'ambulance_station') { type = 'Ambulance base'; description = 'Emergency ambulance dispatch.'; }
    else if (/red cross/i.test(t.name || '')) { type = 'Red Cross'; description = 'Relief, first aid and volunteer rescue support.'; }
    if (!type) continue;
    seenRaw.add(osmId);
    if (features.some((f) => f.properties.osmIds.includes(osmId))) continue;
    add('rescue', { id: `rescue_${osmId}`, osmId, name: t.name || `${type} (${t['name:en'] || 'unnamed in OSM'})`, latitude: c[1], longitude: c[0],
      address: [t['addr:housenumber'], t['addr:street'], t['addr:city']].filter(Boolean).join(', ') || null, type, description,
      source: `OpenStreetMap ${osmId}` });
  }
}

// ── SHELTERS: relief homes / suitable relief locations (real objects only) ───────────────────────
const SHELTER_TYPE = {
  shelter: 'Shelter (OSM)', college: 'College (potential relief shelter)', community_centre: 'Community hall (potential relief shelter)',
  school: 'School (potential relief shelter)', stadium: 'Stadium (potential relief shelter)', government: 'Government building (potential relief shelter)',
  place_of_worship: 'Place-of-worship hall (potential relief shelter)', townhall: 'Town hall (potential relief shelter)',
};
for (const f of readGeo('shelters.geojson')) {
  const p = f.properties;
  const st = (p.osmTags && (p.osmTags.shelter_type || p.osmTags['shelter_type'])) || null;
  if (p.kind === 'shelter' && st && /public_transport|picnic|weather|field|lean_to|sun/i.test(st)) {
    report.excluded.push({ id: p.osmId, name: p.name, reason: `shelter_type=${st} is not an accommodation shelter` });
    continue;
  }
  const designated = p.designation === 'osm-shelter' || p.designation === 'osm-assembly-point';
  add('shelter', {
    id: `shelter_${p.osmId}`, osmId: p.osmId, osmIds: [p.osmId], name: p.displayName || p.name, latitude: p.latitude, longitude: p.longitude,
    address: p.address, type: SHELTER_TYPE[p.kind] || 'Potential relief shelter',
    description: designated ? 'Mapped as a shelter in OpenStreetMap.' : 'Suitable for temporary accommodation of evacuees; official relief designation not verified.',
    capacity: p.capacityEst ?? null, capacityBasis: p.capacityEst ? `estimated: ${p.capacityBasis || 'footprint area / 2.5–4 m² per person'}` : null,
    status: designated ? 'listed as shelter in source' : 'candidate (not officially designated)',
    region: p.region, area: p.area, source: p.source || `OpenStreetMap ${p.osmId}`,
  });
}

// ── VALIDATION ───────────────────────────────────────────────────────────────────────────────────
const CATS = ['hospital', 'fire', 'rescue', 'shelter'];
const ids = new Set();
const valid = [];
let invalid = 0;
let duplicates = 0;
for (const f of features) {
  const p = f.properties;
  const problems = [];
  if (!p.id) problems.push('missing id');
  if (!p.name) problems.push('missing name');
  if (!CATS.includes(p.category)) problems.push('bad category');
  if (!Number.isFinite(p.latitude) || p.latitude < -90 || p.latitude > 90) problems.push('bad latitude');
  if (!Number.isFinite(p.longitude) || p.longitude < -180 || p.longitude > 180) problems.push('bad longitude');
  if (Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && !inSim(p.longitude, p.latitude)) problems.push('outside coverage');
  if (ids.has(p.id)) { duplicates++; problems.push('duplicate id'); }
  if (problems.length) { invalid++; report.excluded.push({ id: p.id, name: p.name, reason: problems.join('; ') }); continue; }
  ids.add(p.id);
  valid.push(f);
}

const counts = Object.fromEntries(CATS.map((c) => [c, valid.filter((f) => f.properties.category === c).length]));
counts.total = valid.length;
report.counts = counts;
report.invalid = invalid;
report.duplicateIds = duplicates;
report.byType = {};
for (const f of valid) {
  const k = `${f.properties.category}: ${f.properties.type}`;
  report.byType[k] = (report.byType[k] || 0) + 1;
}

fs.writeFileSync(path.join(GEO, 'emergency_facilities.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  metadata: {
    title: 'Puducherry disaster-response facilities (four categories)',
    categories: CATS,
    classification: 'REAL locations from OpenStreetMap (ODbL); status/capacity fields as labelled',
    coverage: 'regions.sim (Puducherry urban region + surrounding response area); Karaikal, Mahe and Yanam are not covered',
    note: 'Facilities from verified available data — may not include every facility. Colours come only from src/config/facilityCategories.js.',
    generatedAt: report.generatedAt,
    counts,
  },
  features: valid,
}));
fs.mkdirSync(REPORTS, { recursive: true });
fs.writeFileSync(path.join(REPORTS, 'emergency_facilities_report.json'), JSON.stringify(report, null, 2));

console.log(`Hospitals: ${counts.hospital}`);
console.log(`Fire facilities: ${counts.fire}`);
console.log(`Rescue facilities: ${counts.rescue}`);
console.log(`Shelters: ${counts.shelter}`);
console.log(`Total facilities: ${counts.total}`);
console.log(`Invalid records: ${invalid}  Duplicate IDs: ${duplicates}  Excluded: ${report.excluded.length}`);
