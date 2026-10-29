/**
 * Loads and validates the ONE central facility dataset (public/geographic_data/emergency_facilities.geojson).
 * Invalid records are excluded from rendering and reported; counts are logged so the dataset can be compared with what is drawn.
 */
import { FACILITY_CATEGORY_IDS } from '../../../config/facilityCategories.js';

export const FACILITY_DATA_URL = '/geographic_data/emergency_facilities.geojson';

/**
 * @returns {Promise<{facilities:object[], counts:object, invalid:object[], duplicates:string[], metadata:object}>}
 */
export async function loadFacilities(url = FACILITY_DATA_URL) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`facility dataset unavailable (${res.status} ${url})`);
  const fc = await res.json();
  const facilities = [];
  const invalid = [];
  const duplicates = [];
  const seen = new Set();
  for (const f of fc.features || []) {
    const p = { ...(f.properties || {}) };
    const lon = Number(p.longitude ?? f.geometry?.coordinates?.[0]);
    const lat = Number(p.latitude ?? f.geometry?.coordinates?.[1]);
    const problems = [];
    if (!p.id) problems.push('missing id');
    if (!p.name) problems.push('missing name');
    // Classify primary medical assistance points, clinics, and health sub-centres separately from major hospitals
    if (p.category === 'hospital') {
      const isAssistancePoint = ['Clinic', 'Primary Health Centre (PHC)', 'Health sub-centre', 'Medical facility', "Doctors' practice"].includes(p.type);
      if (isAssistancePoint) {
        p.category = 'medical';
      }
    }
    if (!FACILITY_CATEGORY_IDS.includes(p.category)) problems.push(`unknown category "${p.category}"`);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) problems.push('invalid latitude');
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) problems.push('invalid longitude');
    if (p.id && seen.has(p.id)) { duplicates.push(p.id); problems.push('duplicate id'); }
    if (problems.length) { invalid.push({ id: p.id, name: p.name, problems }); continue; }
    seen.add(p.id);
    p.longitude = lon;
    p.latitude = lat;
    facilities.push(p);
  }
  const counts = Object.fromEntries(FACILITY_CATEGORY_IDS.map((c) => [c, facilities.filter((x) => x.category === c).length]));
  counts.total = facilities.length;
  console.info(`[Facilities] Hospitals (Red): ${counts.hospital}`);
  console.info(`[Facilities] Fire facilities (Orange): ${counts.fire}`);
  console.info(`[Facilities] Shelters (Blue): ${counts.shelter}`);
  console.info(`[Facilities] Rescue facilities (Purple): ${counts.rescue}`);
  console.info(`[Facilities] Medical Assistance (Green): ${counts.medical}`);
  console.info(`[Facilities] Total facilities: ${counts.total}`);
  console.info(`[Facilities] Invalid records: ${invalid.length}  Duplicate IDs: ${duplicates.length}`);
  if (invalid.length) console.warn('[Facilities] invalid records (not rendered):', invalid);
  return { facilities, counts, invalid, duplicates, metadata: fc.metadata || {} };
}
