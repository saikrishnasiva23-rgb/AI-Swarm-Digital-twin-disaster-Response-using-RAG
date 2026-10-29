#!/usr/bin/env node
/**
 * build-pois.mjs — bake the REAL facility point datasets of the Puducherry Digital Twin.
 *
 * Owner: DATA-BUILD-POI.  Contract: docs/ARCHITECTURE.md §4 (required hospitals), §5.5 (facility datasets),
 * §5.7b (pipeline conventions), §5.8 + §21 (complete medical-facility dataset, ownership colours, hospital_state).
 *
 * Inputs (read-only; never downloads — run scripts/fetch-osm.mjs first):
 *   data-raw/fetch-manifest.json + data-raw/overpass/{hospitals,facilities,shelters,landmarks,places,boundaries,
 *   water,buildings}__*.json, public/geographic_data/terrain/dem.json + dem.bin (elevM),
 *   optional public/geographic_data/sea.geojson + terrain/surface_mask.bin (used when present),
 *   scripts/config/hospital_ownership_curated.json (curated ownership table, §21.3 step 3).
 * Outputs:
 *   public/geographic_data/{hospitals,shelters,facilities,landmarks}.geojson
 *   public/simulation_config/hospital_state.json             (CONFIGURED seeds: 7 required hospitals only)
 *   data-raw/parts/build-pois.json                            (manifest fragment for finalize-data.mjs + report)
 *   data-raw/reports/medical_exclusions.json                  (every excluded raw medical element + reason)
 *   data-raw/reports/medical_dataset_summary.json             (counts/merges/classification audit)
 *
 * Ids are deterministic: H-/S-/F-/L- + OSM id (n123 | w123 | r123). Positions: node → its coordinate;
 * way/relation → area-weighted centroid of the largest outer ring (that ring, ≤ 60 vertices, is the footprint).
 * Point-mapped facilities get the footprint of the raw OSM building containing them when one exists
 * (footprintSource says so). The build FAILS (exit 1) if a required hospital is missing, is > 600 m from its
 * §4 position, has the wrong colour class, or if any raw medical element is unaccounted for.
 *
 * Usage: node scripts/build-pois.mjs [--quiet]
 */
import { readJson, writeJson, rel, loadRawDataset, loadDem, loadOptionalMasks, createPlaceLookup, createRegionClassifier, REGION_UT } from './lib/poi-io.mjs';
import { haversineM, inBox, simplifyRing } from './lib/poi-geo.mjs';
import { buildHospitals, EXCLUSION_TEXT } from './lib/poi-hospitals.mjs';
import { createBuildingLookup } from './lib/poi-buildings.mjs';
import { buildShelters } from './lib/poi-shelters.mjs';
import { buildFacilities } from './lib/poi-facilities.mjs';
import { buildLandmarks } from './lib/poi-landmarks.mjs';
import { buildHospitalState } from './lib/poi-state.mjs';
import { nameMatch } from './lib/poi-names.mjs';

const QUIET = process.argv.includes('--quiet');
const log = (...a) => {
  if (!QUIET) console.log(...a);
};
const LICENSE = 'ODbL 1.0 (© OpenStreetMap contributors)';
const SOURCE = 'OpenStreetMap via Overpass API';

function countBy(features, key) {
  const out = {};
  for (const f of features) {
    const v = f.properties[key];
    out[v] = (out[v] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
}

function bboxOf(features) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const f of features) {
    const [x, y] = f.geometry.coordinates;
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return features.length ? [w, s, e, n].map((v) => Math.round(v * 1e6) / 1e6) : null;
}

function featureCollection(id, features, meta) {
  return { type: 'FeatureCollection', name: id, metadata: meta, features };
}

function main() {
  const t0 = Date.now();
  const generatedAt = new Date().toISOString();
  const region = readJson(rel('config', 'region.json'));
  const regions = region.regions;
  const manifest = readJson(rel('data-raw', 'fetch-manifest.json'));
  const curated = readJson(rel('scripts', 'config', 'hospital_ownership_curated.json'));
  const fetchedAt = (id) => {
    const tiles = (manifest.datasets[id] && manifest.datasets[id].tiles) || [];
    return tiles.map((t) => t.fetchedAt).sort().pop() || manifest.generatedAt;
  };

  // ---------- inputs
  const raw = {};
  for (const id of ['hospitals', 'facilities', 'shelters', 'landmarks', 'places', 'boundaries', 'water', 'buildings']) raw[id] = loadRawDataset(manifest, id);
  log(`raw: ${Object.entries(raw).map(([k, v]) => `${k}=${v.length}`).join(' ')}`);
  const dem = loadDem();
  const masks = loadOptionalMasks(dem);
  const places = createPlaceLookup(raw.places);
  const regionCls = createRegionClassifier(raw.boundaries);
  const coverage = (manifest.datasets.buildings.tiles || []).map((t) => t.bbox);
  const buildings = createBuildingLookup(raw.buildings, coverage);
  log(`buildings lookup: ${buildings.count} footprints; places: ${places.places.length}; region relations: ${regionCls.relations.map((r) => r.id).join(',')}`);

  // ---------- hospitals
  const H = buildHospitals({
    rawEls: raw.hospitals,
    entranceEls: raw.facilities.filter((e) => e.tags && e.tags.emergency === 'emergency_ward_entrance'),
    curated,
    places,
    region: regionCls,
    fetchedAt: fetchedAt('hospitals'),
  });
  for (const f of H.features) {
    const p = f.properties;
    if (!p.footprint && p.locationSource === 'osm-node') {
      const b = buildings.containing(p.longitude, p.latitude);
      if (b) {
        p.footprint = simplifyRing(b.ring, 60, 0.25);
        p.footprintAreaM2 = Math.round(b.areaM2);
        p.footprintKind = 'building';
        p.footprintSource = `${b.id} (OSM building containing the node)`;
      }
    }
    delete f._members;
  }
  const hospitalFeatures = H.features;

  // accounting: every raw element = primary | merged | excluded
  const rawIds = raw.hospitals.map((e) => `${e.type[0]}${e.id}`);
  const primaryIds = hospitalFeatures.map((f) => f.properties.osmId);
  const mergedIds = hospitalFeatures.flatMap((f) => f.properties.osmIdsMerged.filter((x) => x !== f.properties.osmId));
  const excludedIds = H.exclusions.map((e) => e.osmId);
  const accounted = new Map();
  for (const x of [...primaryIds, ...mergedIds, ...excludedIds]) accounted.set(x, (accounted.get(x) || 0) + 1);
  const unaccounted = rawIds.filter((x) => !accounted.has(x));
  const doubled = [...accounted].filter(([, n]) => n > 1).map(([x]) => x);

  // required seven
  const required = curated.entries
    .filter((c) => c.required)
    .map((c) => {
      const f = hospitalFeatures.find((x) => x.properties.curatedKey === c.key);
      if (!f) return { key: c.key, missing: true };
      const p = f.properties;
      return {
        key: c.key,
        id: p.id,
        name: p.name,
        shortName: p.shortName,
        lat: p.latitude,
        lon: p.longitude,
        expected: c.expected,
        distanceM: Math.round(haversineM(p.longitude, p.latitude, c.expected.lon, c.expected.lat)),
        colorClass: p.colorClass,
        ownership: p.ownership,
        osmIdsMerged: p.osmIdsMerged,
        locationSource: p.locationSource,
      };
    });
  const expectColour = { jipmer: 'government', igggh: 'government', igmcri: 'government', rggwch: 'government', pims: 'medicalCollege', svmch: 'medicalCollege', smvmch: 'medicalCollege' };

  const exclusionsByReason = {};
  for (const e of H.exclusions) exclusionsByReason[e.reasonCode] = (exclusionsByReason[e.reasonCode] || 0) + 1;
  const ownershipBasisCounts = {};
  for (const f of hospitalFeatures) {
    const b = f.properties.classificationBasis;
    const k = b.startsWith('osm:') ? 'osm tag' : b.startsWith('name rule') ? 'name rule' : b.startsWith('curated') ? 'curated table' : 'unclassified';
    ownershipBasisCounts[k] = (ownershipBasisCounts[k] || 0) + 1;
  }
  // facilities with equal / same-distinctive names that the dedup kept apart (different sites) — audit list
  const sameNameKeptSeparate = [];
  for (let i = 0; i < hospitalFeatures.length; i++) {
    for (let j = i + 1; j < hospitalFeatures.length; j++) {
      const a = hospitalFeatures[i].properties;
      const b = hospitalFeatures[j].properties;
      const m = nameMatch(a.osmName || a.name, b.osmName || b.name);
      if (m !== 'equal' && m !== 'distinct') continue;
      sameNameKeptSeparate.push({
        ids: [a.id, b.id],
        names: [a.name, b.name],
        areas: [a.area, b.area],
        distanceM: Math.round(haversineM(a.longitude, a.latitude, b.longitude, b.latitude)),
        match: m,
        note: 'same/similar name at different sites (beyond the dedup radius, no shared footprint) — kept as separate facilities',
      });
    }
  }
  const byRuleOrCurated = hospitalFeatures
    .filter((f) => /^(name rule|curated)/.test(f.properties.classificationBasis))
    .map((f) => ({ id: f.properties.id, name: f.properties.name, ownership: f.properties.ownership, colorClass: f.properties.colorClass, basis: f.properties.classificationBasis }));

  const medicalSummary = {
    generatedAt,
    generatedBy: 'scripts/build-pois.mjs (DATA-BUILD-POI)',
    source: { dataset: 'hospitals', description: manifest.datasets.hospitals.notes, fetchedAt: fetchedAt('hospitals'), osmBase: manifest.osmBaseTimestamp, license: LICENSE },
    coverage: { area: 'regions.sim', bbox: regions.sim, regionRule: `region = '${REGION_UT}' inside OSM Puducherry admin relations ${regionCls.relations.map((r) => r.id).join(' / ')} (point-in-polygon), else 'Tamil Nadu — surrounding response area'` },
    accounting: {
      rawElements: rawIds.length,
      features: hospitalFeatures.length,
      mergedIntoOtherFeatures: mergedIds.length,
      excluded: excludedIds.length,
      balanced: unaccounted.length === 0 && doubled.length === 0 && hospitalFeatures.length + mergedIds.length + excludedIds.length === rawIds.length,
      unaccounted,
      doubled,
    },
    counts: {
      byColorClass: countBy(hospitalFeatures, 'colorClass'),
      byOwnership: countBy(hospitalFeatures, 'ownership'),
      byFacilityType: countBy(hospitalFeatures, 'facilityType'),
      byCategory: countBy(hospitalFeatures, 'category'),
      byRegion: countBy(hospitalFeatures, 'region'),
      byTier: countBy(hospitalFeatures, 'tier'),
      medicalColleges: hospitalFeatures.filter((f) => f.properties.isMedicalCollege).length,
      withFootprint: hospitalFeatures.filter((f) => f.properties.footprint).length,
      emergencyOpen: hospitalFeatures.filter((f) => f.properties.emergencyAccess === 'open').length,
    },
    required,
    ownershipRule: 'ARCHITECTURE §21.3: (1) explicit OSM operator:type / operator tags → (2) documented name rules (scripts/lib/poi-hospitals.mjs NAME_RULES) → (3) curated table scripts/config/hospital_ownership_curated.json (entries marked "override" beat a contradicting OSM tag; listed under ownershipConflicts) → (4) unknown. colorClass: government/public_sector → government (BLUE); else medical college → medicalCollege (CYAN); else private → private (PURPLE); else other (WHITE).',
    ownershipBasisCounts,
    classifiedByNameRuleOrCurated: byRuleOrCurated,
    ownershipConflicts: H.ownershipConflicts,
    mergedGroups: H.mergedGroups,
    forcedCuratedMerges: H.forcedMerges,
    containedButSeparate: H.containedButSeparate,
    sameNameKeptSeparate,
    exclusionsByReason: Object.fromEntries(Object.entries(exclusionsByReason).map(([k, n]) => [k, { count: n, reason: EXCLUSION_TEXT[k] }])),
    emergencyEntrances: H.entranceReport.map((e) => ({ osmId: e.osmId, name: e.name, attachedTo: e.attachedTo })),
  };
  const medicalExclusions = {
    generatedAt,
    generatedBy: 'scripts/build-pois.mjs (DATA-BUILD-POI)',
    note: 'Every raw OSM element of the hospitals dataset (amenity=hospital|clinic|doctors, healthcare=hospital|clinic|centre|doctor inside regions.sim) that is NOT in hospitals.geojson — neither as a facility nor merged into one (osmIdsMerged) — with the reason. Emergency-ward entrances (from the raw facilities dataset) are listed separately: they are attached to their parent hospital as emergencyEntrances.',
    rawElements: rawIds.length,
    excludedCount: H.exclusions.length,
    reasons: EXCLUSION_TEXT,
    exclusions: H.exclusions,
    attachedEmergencyEntrances: H.entranceReport,
  };

  // ---------- shelters / facilities / landmarks
  const S = buildShelters({ els: raw.shelters, waterEls: raw.water, buildings, dem, masks, regions, places, region: regionCls, fetchedAt: fetchedAt('shelters') });
  const F = buildFacilities({
    facilityEls: raw.facilities,
    townhallEls: raw.shelters.filter((e) => e.tags && e.tags.amenity === 'townhall'),
    buildingEls: raw.buildings,
    buildings,
    places,
    region: regionCls,
    dem,
    fetchedAt: fetchedAt('facilities'),
  });
  const L = buildLandmarks({ landmarkEls: raw.landmarks, buildingEls: raw.buildings, buildings, places, region: regionCls, dem, fetchedAt: fetchedAt('landmarks') });

  // ---------- hard checks (fail the build loudly)
  const errors = [];
  for (const r of required) {
    if (r.missing) errors.push(`required hospital ${r.key} missing`);
    else {
      if (r.distanceM > 600) errors.push(`required hospital ${r.key} is ${r.distanceM} m from its §4 position`);
      if (r.colorClass !== expectColour[r.key]) errors.push(`required hospital ${r.key} colorClass ${r.colorClass} != ${expectColour[r.key]}`);
    }
  }
  if (!medicalSummary.accounting.balanced) errors.push(`medical accounting unbalanced: unaccounted=${unaccounted.join(',')} doubled=${doubled.join(',')}`);
  for (const [name, feats] of [['hospitals', hospitalFeatures], ['shelters', S.features], ['facilities', F.features], ['landmarks', L.features]]) {
    const ids = new Set();
    for (const f of feats) {
      if (ids.has(f.id)) errors.push(`${name}: duplicate id ${f.id}`);
      ids.add(f.id);
      const [lon, lat] = f.geometry.coordinates;
      if (!inBox(lon, lat, regions.sim)) errors.push(`${name}: ${f.id} outside regions.sim`);
    }
  }
  const shelterCore = S.features.filter((f) => f.properties.inCore).length;
  if (S.features.length < 80 || S.features.length > 140 + 20) errors.push(`shelters: ${S.features.length} selected (target 80–140)`);
  if (shelterCore < 60) errors.push(`shelters: only ${shelterCore} inside regions.core (need ≥ 60)`);

  // ---------- write outputs
  const meta = (id, classification, fieldClassification, notes) => ({
    dataset: id,
    generatedAt,
    generatedBy: 'scripts/build-pois.mjs (DATA-BUILD-POI)',
    source: SOURCE,
    license: LICENSE,
    fetchedAt: fetchedAt(id),
    classification,
    fieldClassification,
    notes,
  });
  const FC = {
    hospitals: {
      geometry: 'REAL', name: 'REAL', osmName: 'REAL', nameLocal: 'REAL', address: 'REAL', phone: 'REAL', website: 'REAL', operator: 'REAL', operatorType: 'REAL', emergency: 'REAL', osmBeds: 'REAL',
      healthcareSpeciality: 'REAL', emergencyEntrances: 'REAL', wikidata: 'REAL', footprint: 'REAL', footprintAreaM2: 'REAL', latitude: 'REAL', longitude: 'REAL', region: 'REAL', status: 'REAL', emergencyAccess: 'REAL',
      category: 'ESTIMATED', facilityType: 'ESTIMATED', ownership: 'ESTIMATED', isMedicalCollege: 'ESTIMATED', colorClass: 'ESTIMATED', specialties: 'ESTIMATED', area: 'ESTIMATED', footprintKind: 'ESTIMATED',
      shortName: 'CONFIGURED', tier: 'CONFIGURED', curatedKey: 'CONFIGURED', operatorCurated: 'CONFIGURED', classificationBasis: 'ESTIMATED', dedupNote: 'ESTIMATED', osmIdsMerged: 'ESTIMATED',
    },
    shelters: {
      geometry: 'REAL', name: 'REAL', kind: 'REAL', osmTags: 'REAL', footprint: 'REAL', footprintAreaM2: 'REAL', address: 'REAL', osmCapacity: 'REAL', region: 'REAL', latitude: 'REAL', longitude: 'REAL',
      capacityEst: 'ESTIMATED', capacityBasis: 'ESTIMATED', elevM: 'ESTIMATED', builtAreaM2: 'ESTIMATED', floors: 'ESTIMATED', footprintKind: 'ESTIMATED', area: 'ESTIMATED', selectionScore: 'ESTIMATED',
      designation: 'CONFIGURED', displayName: 'CONFIGURED',
    },
    facilities: {
      geometry: 'REAL', name: 'REAL', kind: 'REAL', subKind: 'REAL', operator: 'REAL', osmTags: 'REAL', footprint: 'REAL', footprintAreaM2: 'REAL', address: 'REAL', region: 'REAL', latitude: 'REAL', longitude: 'REAL',
      elevM: 'ESTIMATED', area: 'ESTIMATED', osmIdsMerged: 'ESTIMATED', displayName: 'CONFIGURED',
    },
    landmarks: {
      geometry: 'REAL', name: 'REAL', osmName: 'REAL', wikidata: 'REAL', wikipedia: 'REAL', osmTags: 'REAL', footprint: 'REAL', footprintAreaM2: 'REAL', address: 'REAL', region: 'REAL', latitude: 'REAL', longitude: 'REAL',
      kind: 'ESTIMATED', elevM: 'ESTIMATED', area: 'ESTIMATED', osmIdsMerged: 'ESTIMATED', dedupNote: 'ESTIMATED', mustHaveKeys: 'CONFIGURED',
    },
  };
  const NOTES = {
    hospitals:
      'COMPLETE medical-facility dataset of the verified source (OSM) inside regions.sim (ARCHITECTURE §21.2): every human-health facility (hospitals of any size/ownership/speciality, medical-college hospitals, PHC/CHC/sub-centres, ESI, named clinics and doctors as category medical_facility); non-facilities/non-human-health objects excluded (data-raw/reports/medical_exclusions.json), duplicates merged (osmIdsMerged, dedupNote). Ownership/colorClass by the §21.3 rule (classificationBasis per feature; curated table scripts/config/hospital_ownership_curated.json — public information, verify). region and status derive from REAL OSM geometry/tags; area = nearest OSM place name. footprintKind "site" = campus/site outline (draw as outline, do not extrude as one building); footprintSource names the OSM element. NO capacity data here — see simulation_config/hospital_state.json (7 required hospitals only; others NO DATA). "Hospitals from verified available dataset — OpenStreetMap (ODbL); may not include every facility."',
    shelters:
      'Shelter CANDIDATES: real OSM buildings/sites suitable as emergency shelters (schools, colleges, community centres, town halls, stadiums, government buildings, large places of worship) plus every OSM amenity=shelter / assembly point; NOT officially designated cyclone/flood shelters (designation "candidate" unless OSM tags it). capacityEst ESTIMATED from footprint area (capacityBasis per feature, 2.5–4 m²/person, ≤ 5 000); elevM from the SRTM-derived DEM. All on dry land (DEM > 0.5 m, outside OSM water polygons).',
    facilities:
      'Emergency & public facilities from OSM (fire, police, disaster management incl. OSM lifeguard posts, government offices incl. town halls and Raj Nivas — the raw OSM building "Palais du Governeur" — airport, railway/bus stations, port, helipads, lighthouse, power substations, water works). Named or significant only; Anganwadi child-care centres and private halls tagged amenity=townhall are not offices. name = OSM name (REAL); displayName = readable name (segment of a ";"-joined OSM name, common name of a seat building, or "<kind> (unnamed in OSM) — <place>"). Hospitals are in hospitals.geojson; fuel stations and water towers are not included in this build.',
    landmarks:
      'Named landmarks from OSM (monuments, temples, churches, mosques, museums, beaches, parks, heritage, viewpoints, markets, notable institutions); bus stops, paths, shops, benches and graves without notability excluded; several OSM objects of one landmark merged (osmIdsMerged, dedupNote). mustHaveKeys marks the ARCHITECTURE §5.5 must-have landmarks; Raj Nivas comes from the raw OSM building "Palais du Governeur" (name:en "Governor\'s Residence") with a display name from the must-have list (nameNote).',
  };
  const outputs = [
    ['hospitals', hospitalFeatures, 'REAL'],
    ['shelters', S.features, 'REAL'],
    ['facilities', F.features, 'REAL'],
    ['landmarks', L.features, 'REAL'],
  ];
  const fragment = { generatedAt, generatedBy: 'scripts/build-pois.mjs (DATA-BUILD-POI)', datasets: {}, configs: {}, report: {} };
  for (const [id, feats, cls] of outputs) {
    const file = `${id}.geojson`;
    const bytes = writeJson(rel('public', 'geographic_data', file), featureCollection(id, feats, meta(id, cls, FC[id], NOTES[id])));
    fragment.datasets[id] = {
      file,
      kind: 'geojson',
      classification: cls,
      fieldClassification: Object.fromEntries(Object.entries(FC[id]).filter(([, v]) => v !== 'REAL')),
      fieldClassificationAll: FC[id],
      source: SOURCE,
      license: LICENSE,
      fetchedAt: fetchedAt(id),
      featureCount: feats.length,
      bbox: bboxOf(feats),
      bytes,
      notes: NOTES[id],
    };
  }
  const state = buildHospitalState(hospitalFeatures, generatedAt);
  writeJson(rel('public', 'simulation_config', 'hospital_state.json'), state, { pretty: true });
  fragment.configs.hospital_state = {
    file: 'simulation_config/hospital_state.json',
    classification: 'CONFIGURED',
    fieldClassification: state.fieldClassification,
    entries: Object.keys(state.hospitals).length,
    notes: state.note,
  };
  fragment.report = {
    hospitals: { features: hospitalFeatures.length, byColorClass: medicalSummary.counts.byColorClass, byTier: medicalSummary.counts.byTier, accounting: medicalSummary.accounting, required },
    shelters: { features: S.features.length, inCore: shelterCore, byKind: countBy(S.features, 'kind'), byDesignation: countBy(S.features, 'designation'), totalCapacityEst: S.features.reduce((s, f) => s + f.properties.capacityEst, 0), selection: S.stats.selection, pool: S.stats.pool, rejected: S.rejected, masks: masks.notes, waterPolygons: S.waterPolygons },
    facilities: { features: F.features.length, byKind: countBy(F.features, 'kind'), merges: F.merges, skipped: F.skipped, seatBuildingsFromRawBuildings: F.seatBuildings },
    landmarks: { features: L.features.length, byKind: countBy(L.features, 'kind'), mustHave: L.mustHave, missingInLandmarkData: L.missingInLandmarkData, supplementedFromBuildings: L.supplementedFromBuildings, merges: L.merges, dropped: L.dropped },
    errors,
    seconds: Math.round((Date.now() - t0) / 100) / 10,
  };
  writeJson(rel('data-raw', 'parts', 'build-pois.json'), fragment, { pretty: true });
  writeJson(rel('data-raw', 'reports', 'medical_exclusions.json'), medicalExclusions, { pretty: true });
  writeJson(rel('data-raw', 'reports', 'medical_dataset_summary.json'), medicalSummary, { pretty: true });

  // ---------- console summary
  log(`hospitals: ${hospitalFeatures.length} features (raw ${rawIds.length} = ${hospitalFeatures.length} + ${mergedIds.length} merged + ${excludedIds.length} excluded) colour ${JSON.stringify(medicalSummary.counts.byColorClass)}`);
  for (const r of required) log(`  ${r.key.padEnd(7)} ${r.id} ${r.colorClass} ${r.distanceM} m from §4  ${r.name}`);
  log(`shelters: ${S.features.length} (${shelterCore} in core) rejected ${S.rejected.length}; masks: ${masks.notes.join('; ')}`);
  log(`facilities: ${F.features.length} ${JSON.stringify(countBy(F.features, 'kind'))}`);
  log(`landmarks: ${L.features.length}; must-have found ${L.mustHave.filter((m) => m.found).length}/${L.mustHave.length}${L.mustHave.some((m) => !m.found) ? ` missing: ${L.mustHave.filter((m) => !m.found).map((m) => m.label).join(', ')}` : ''}`);
  log(`hospital_state: ${Object.keys(state.hospitals).length} configured entries; done in ${fragment.report.seconds} s`);
  if (errors.length) {
    console.error(`BUILD CHECKS FAILED:\n  ${errors.join('\n  ')}`);
    process.exitCode = 1;
  }
}

main();
