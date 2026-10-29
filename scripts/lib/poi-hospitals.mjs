/**
 * poi-hospitals.mjs — COMPLETE medical-facility dataset (DATA-BUILD-POI; ARCHITECTURE §21.2/§21.3, supersedes
 * the hospital parts of §5.5/§5.8).
 *
 * Input: every element of the raw OSM 'hospitals' dataset (amenity=hospital|clinic|doctors, healthcare=
 * hospital|clinic|centre|doctor inside regions.sim) + emergency-ward entrances from the raw 'facilities' dataset.
 *
 * Pipeline (every decision is recorded so the result can be audited):
 *  1. EXCLUDE non-facilities / non-human-health objects only (EXCLUSION_RULES): veterinary, pharmacies,
 *     spa/massage/wellness/beauty, hearing-aid/optical shops, diagnostic-only labs, Anganwadi (ICDS child-care)
 *     centres. Unnamed objects are excluded later ONLY if they cannot be attached to a named facility.
 *  2. DEDUP named records (union-find), rules in order:
 *       a. same normalised name ('equal'/'distinct' match, poi-names.mjs) within 250 m (point↔footprint distance);
 *       b. same distinctive name (e.g. "CERTH India" / "Certh India Hospital") within 500 m;
 *       c. generic name ("General Hospital", "Health Center", "Community Health Centre") contained in the other
 *          name and within 100 m;
 *       d. a node inside a facility footprint with a compatible name (campus relation + hospital node);
 *       e. place-keyed government primary-care units: same facility type (PHC / CHC / sub-centre) AND same place
 *          name (spelling variants allowed) anywhere in the coverage area — one such unit exists per place, so
 *          two records are one facility mapped twice (typically an older import with displaced points); the kept
 *          position is the record nearest to the OSM place node of that name when the records are > 1 km apart.
 *     Different names / services in different buildings stay separate (a node inside a footprint with an
 *     unrelated name is reported under containedButSeparate).
 *  3. Unnamed records are attached to a named facility when the named point lies inside their outline, they lie
 *     inside the named facility's footprint, or their outline is ≤ 25 m from the named point; otherwise they are
 *     excluded as unidentifiable.
 *  4. Per facility: primary record (curated primaryOsmId for the seven required, else the richest record),
 *     position = primary geometry (node coordinate / area-weighted centroid of the largest outer ring), footprint
 *     ≤ 60 vertices, facilityType/category/specialties from tags + name keywords, ownership by §21.3
 *     (explicit OSM tags → documented name rules → curated table → 'unknown'; curated 'override' entries beat a
 *     contradicting tag and are reported), colorClass ownership-first, region by point-in-polygon, area = nearest
 *     OSM place.
 *
 * Every raw element ends up exactly once as: a feature's primary record, a merged record (osmIdsMerged of a
 * feature), or an exclusion with a reason.
 */
import { elementGeometry, haversineM, distanceToRingM, pointInRing, simplifyRing, round6 } from './poi-geo.mjs';
import { nameMatch, nameTokens, distinctiveTokens, tokenSimilar } from './poi-names.mjs';
import { osmId } from './poi-io.mjs';

export const FACILITY_TYPES = [
  'general_hospital', 'medical_college_hospital', 'specialty_hospital', 'women_children_hospital', 'maternity_home',
  'nursing_home', 'eye_hospital', 'dental_hospital', 'phc', 'chc', 'sub_centre', 'esi', 'clinic', 'doctors', 'other',
];
const HOSPITAL_TYPES = new Set([
  'general_hospital', 'medical_college_hospital', 'specialty_hospital', 'women_children_hospital', 'maternity_home',
  'nursing_home', 'eye_hospital', 'dental_hospital', 'chc',
]);
const PLACE_KEYED_TYPES = new Set(['phc', 'chc', 'sub_centre']);
export const OWNERSHIP_VALUES = ['government', 'private', 'medical_college', 'public_sector', 'other', 'unknown'];
export const COLOR_CLASSES = ['government', 'private', 'medicalCollege', 'other'];

/** Exclusion rules (non-facilities / non-human-health). `s` = name + description + healthcare:speciality. */
export const EXCLUSION_RULES = [
  {
    code: 'veterinary',
    text: 'veterinary / animal-health facility (not human health)',
    test: (t, s) => t.amenity === 'veterinary' || t.healthcare === 'veterinary' || /\b(pet|vet|veterinary|animal|cattle|livestock)\b/i.test(s) || /கால்நடை/.test(s),
  },
  {
    code: 'pharmacy',
    text: 'pharmacy / chemist (retail, not a care facility)',
    test: (t, s) => t.amenity === 'pharmacy' || t.healthcare === 'pharmacy' || t.shop === 'chemist' || /\b(pharmacy|pharmacies|chemists?|druggists?|medicals)\b/i.test(s),
  },
  {
    code: 'spa_wellness_beauty',
    text: 'spa / massage / wellness / beauty business (not a medical facility)',
    test: (t, s) => t.leisure === 'spa' || /^(beauty|massage|hairdresser)$/.test(t.shop || '') || /\b(spa|massage|wellness|beauty|salon|parlou?r)\b/i.test(s),
  },
  {
    code: 'hearing_aid_optical_shop',
    text: 'hearing-aid or optical shop (retail)',
    test: (t, s) => /^(optician|hearing_aids)$/.test(t.shop || '') || /\b(opticals?|optician|spectacles|hearing aids?)\b/i.test(s),
  },
  {
    code: 'diagnostic_only',
    text: 'laboratory / diagnostic-only unit without patient care',
    test: (t, s, name) =>
      t.healthcare === 'laboratory' ||
      (t['healthcare:speciality'] && /^(diagnostic|radiology|pathology)(;(diagnostic|radiology|pathology))*$/.test(t['healthcare:speciality'].replace(/\s/g, ''))) ||
      (/\b(lab|labs|laborator(y|ies)|diagnostics?|scans?|x-?ray|imaging)\b/i.test(name || '') && !/\b(hospital|clinic|nursing|health cent(re|er))\b/i.test(name || '')),
  },
  {
    code: 'not_a_medical_facility',
    text: 'not a medical facility (Anganwadi child-care / nutrition centre of the ICDS scheme)',
    test: (t, s) => /angan\s?[wv]adi/i.test(s),
  },
];
export const EXCLUSION_TEXT = Object.fromEntries([
  ...EXCLUSION_RULES.map((r) => [r.code, r.text]),
  ['unnamed_unidentifiable', 'unnamed object that cannot be identified (no name / short_name and not attachable to a named facility)'],
  ['emergency_ward_entrance', 'emergency-ward entrance (an entrance, not a facility) — attached to its parent hospital as emergencyEntrances'],
]);

/** Documented name rules (§21.3 step 2). */
export const NAME_RULES = [
  { label: 'Government / Govt', re: /\b(government|govt\.?|gouvernement)(?=\s|,|$)/i, ownership: 'government' },
  { label: 'Primary Health Centre / PHC', re: /primary health (cent(re|er)|care)|\bu?phc\b/i, ownership: 'government' },
  { label: 'Urban Health Centre', re: /\burban (primary )?health cent(re|er)/i, ownership: 'government' },
  { label: 'Community Health Centre / CHC', re: /community health cent(re|er)|\bchc\b/i, ownership: 'government' },
  { label: 'Health Sub-Centre / Sub Centre', re: /sub[\s-]*cent(re|er)/i, ownership: 'government' },
  { label: "ESI / Employees' State Insurance", re: /\besi\b|employees'? state insurance/i, ownership: 'government' },
  { label: 'Pvt Ltd / Private Limited', re: /\b(pvt\.?|private)\s*(ltd\.?|limited)\b/i, ownership: 'private' },
];

const OPERATOR_TYPE_MAP = {
  government: 'government', public: 'government', state: 'government', municipal: 'government', national: 'government',
  military: 'government', public_sector: 'public_sector', private: 'private', private_individual: 'private',
  business: 'private', consortium: 'private', community: 'other', ngo: 'other', religious: 'other', charity: 'other',
  charitable: 'other', non_profit: 'other', cooperative: 'other',
};

const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim().replace(/\s+/g, ' ') : null);

function footprintKindOf(tags, areaM2) {
  if (!areaM2) return null;
  if (tags.building && tags.building !== 'no') return 'building';
  return areaM2 <= 2500 ? 'building' : 'site';
}

function makeRecord(el) {
  const t = el.tags || {};
  const geom = elementGeometry(el);
  let name = clean(t.name);
  let nameNote = null;
  if (name && /^\d+$/.test(name)) {
    const alt = clean(t.short_name) || clean(t['name:en']) || clean(t.alt_name);
    nameNote = `OSM name tag is "${name}" (not a name)${alt ? `; displayed name taken from ${t.short_name ? 'short_name' : t['name:en'] ? 'name:en' : 'alt_name'}` : ''}`;
    name = alt;
  }
  const aliases = [name, clean(t['name:en']), clean(t.official_name), ...(clean(t.short_name) || '').split(';'), ...(clean(t.alt_name) || '').split(';')]
    .map(clean)
    .filter((x) => x && !/^\d+$/.test(x));
  return { id: osmId(el), el, tags: t, name, nameNote, aliases: [...new Set(aliases)], geom, footprintKind: footprintKindOf(t, geom.areaM2) };
}

function exclusionOf(r) {
  const t = r.tags;
  const s = [r.name, t.description, t['healthcare:speciality']].filter(Boolean).join(' | ');
  for (const rule of EXCLUSION_RULES) if (rule.test(t, s, r.name)) return rule.code;
  return null;
}

/** Name + description text used by the type / specialty keyword rules. */
const textOf = (r) => [r.name, ...r.aliases, r.tags.description].filter(Boolean).join(' | ');

/** Medical-college detection from names/description (curated table may also assert it). */
function mcFromText(r) {
  return /medical college|institute of medical sciences|medical education|dental college|medical sciences/i.test(textOf(r));
}

/** facilityType from tags + name keywords (first match wins; documented order). */
export function facilityTypeOf(r, isMedicalCollege) {
  const t = r.tags;
  const nm = [r.name, ...r.aliases].filter(Boolean).join(' | ');
  const txt = textOf(r);
  const hospitalTag = t.amenity === 'hospital' || t.healthcare === 'hospital';
  const clinicName = /\b(clinic|clinique|polyclinic|dispensary|dispensory)\b|eye care(?! hospital)|care cent(re|er)|healthcare cent(re|er)|\bhomeo/i.test(nm);
  if (/\besi\b|employees'? state insurance/i.test(nm)) return 'esi';
  if (/sub[\s-]*cent(re|er)/i.test(txt)) return 'sub_centre';
  if (/community health cent(re|er)|\bchc\b/i.test(txt)) return 'chc';
  if (/primary health (cent(re|er)|care)|\bu?phc\b|urban (primary )?health cent(re|er)/i.test(txt)) return 'phc';
  if (/dental/i.test(nm) && (/hospital|college/i.test(nm) || hospitalTag) && !/clinic/i.test(nm)) return 'dental_hospital';
  if (isMedicalCollege) return 'medical_college_hospital';
  const hospitalName = /hospital|hôpital|hospitel/i.test(nm);
  if (/\beye\b/i.test(nm) && hospitalName) return 'eye_hospital';
  if (/\b(wom[ae]n|child|children|paediatric|pediatric|mother)\b/i.test(nm) && hospitalName) return 'women_children_hospital';
  if (/maternity/i.test(nm) && (hospitalName || /home/i.test(nm))) return 'maternity_home';
  if (/nursing home/i.test(nm)) return 'nursing_home';
  if ((hospitalName || hospitalTag) && !clinicName && /\b(urolog\w*|chest|cardi\w*|heart|ortho\w*|cancer|oncolog\w*|kidney|neuro\w*|fertility|psychiatr\w*)\b/i.test(txt)) return 'specialty_hospital';
  if (hospitalName && !clinicName) return 'general_hospital';
  if (clinicName) return 'clinic';
  if (/health cent(re|er)/i.test(nm)) return 'other';
  if (hospitalTag) return 'general_hospital';
  if (t.amenity === 'clinic' || t.healthcare === 'clinic' || t.healthcare === 'centre') return 'clinic';
  if (t.amenity === 'doctors' || t.healthcare === 'doctor') return 'doctors';
  return 'other';
}

const SPECIALTY_RULES = [
  [/ophthalm|\beye\b/i, 'ophthalmology'],
  [/dental|dentist/i, 'dental'],
  [/\bent\b|otorhinolaryng/i, 'ENT'],
  [/maternity|obstetric/i, 'maternity/obstetrics'],
  [/gyn(a)?ecolog/i, 'gynaecology'],
  [/\bwom[ae]n\b/i, "women's health"],
  [/\bchild|children|paediatric|pediatric|pediatesian/i, 'paediatrics'],
  [/chest|pulmon|tubercul/i, 'chest/pulmonology'],
  [/cardi|heart/i, 'cardiology'],
  [/ortho|bones? (&|and) joints/i, 'orthopaedics'],
  [/cancer|oncolog/i, 'oncology'],
  [/urolog/i, 'urology'],
  [/diabet/i, 'diabetology'],
  [/endocrin|thyroid/i, 'endocrinology'],
  [/psychiat/i, 'psychiatry'],
  [/homeo/i, 'homeopathy'],
  [/siddha/i, 'siddha'],
  [/fertility/i, 'fertility'],
  [/gastro|liver/i, 'gastroenterology'],
  [/speech|hearing|audiolog/i, 'audiology/speech therapy'],
  [/surg/i, 'surgery'],
  [/radiolog/i, 'radiology'],
];

/** specialties[] from healthcare:speciality + clear name/description keywords (sorted, unique). */
export function specialtiesOf(records) {
  const out = new Set();
  for (const r of records) {
    const t = r.tags;
    const parts = [t['healthcare:speciality'], r.name, t.description, t['phone:description']].filter(Boolean);
    for (const p of String(t['healthcare:speciality'] || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean)) {
      if (p === 'general') out.add('general medicine');
      if (p === 'clinic') continue;
    }
    for (const [re, label] of SPECIALTY_RULES) if (parts.some((p) => re.test(p))) out.add(label);
  }
  return [...out].sort();
}

/** Joined OSM address (addr:full preferred) or null. */
export function addressOf(t) {
  if (clean(t['addr:full'])) {
    const pc = clean(t['addr:postcode']);
    const full = clean(t['addr:full']);
    return pc && !full.includes(pc) ? `${full} ${pc}` : full;
  }
  const street = [clean(t['addr:housenumber']), clean(t['addr:street'])].filter(Boolean).join(' ');
  const parts = [clean(t['addr:housename']), street, clean(t['addr:landmark']), clean(t['addr:suburb']), clean(t['addr:city']) || clean(t['addr:subdistrict']) || clean(t['addr:district']), clean(t['addr:state'])].filter(Boolean);
  const dedup = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
  const pc = clean(t['addr:postcode']);
  if (!dedup.length && !pc) return null;
  return `${dedup.join(', ')}${pc ? `${dedup.length ? ' ' : ''}${pc}` : ''}`;
}

/** Distance between two records: point↔footprint aware (0 when one point lies inside the other's footprint). */
function recDist(a, b) {
  let d = haversineM(a.geom.lon, a.geom.lat, b.geom.lon, b.geom.lat);
  if (a.geom.ring) d = Math.min(d, distanceToRingM(b.geom.lon, b.geom.lat, a.geom.ring));
  if (b.geom.ring) d = Math.min(d, distanceToRingM(a.geom.lon, a.geom.lat, b.geom.ring));
  return d;
}

const MATCH_RANK = { equal: 3, distinct: 2, 'generic-subset': 1 };
function bestMatch(a, b) {
  let best = null;
  for (const x of a.aliases) for (const y of b.aliases) {
    const m = nameMatch(x, y);
    if (m && (!best || MATCH_RANK[m] > MATCH_RANK[best])) best = m;
  }
  return best;
}

function placeKey(r) {
  if (!PLACE_KEYED_TYPES.has(r.type) || !r.name) return null;
  const d = [...distinctiveTokens(nameTokens(r.name))];
  return d.length ? d : null;
}
const placeKeyEqual = (a, b) => a.length === b.length && a.every((x) => b.some((y) => tokenSimilar(x, y)));

class UnionFind {
  constructor(n) {
    this.p = Array.from({ length: n }, (_, i) => i);
  }
  find(i) {
    while (this.p[i] !== i) i = this.p[i] = this.p[this.p[i]];
    return i;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p[rb] = ra;
    return ra !== rb;
  }
}

function curatedFor(members, curated) {
  const ids = new Set(members.map((m) => m.id));
  for (const c of curated.entries) if (c.match.osmIds && c.match.osmIds.some((x) => ids.has(x))) return c;
  for (const c of curated.entries) {
    if (!c.match.namePatterns) continue;
    const res = c.match.namePatterns.map((p) => new RegExp(p, 'i'));
    if (members.some((m) => m.aliases.some((a) => res.some((re) => re.test(a))))) return c;
  }
  return null;
}

/** §21.3 ownership for a facility (members: primary first). */
function ownershipOf(members, cur) {
  const tagVerdict = (() => {
    for (const m of members) {
      const ot = clean(m.tags['operator:type']);
      if (ot && OPERATOR_TYPE_MAP[ot.toLowerCase()]) return { ownership: OPERATOR_TYPE_MAP[ot.toLowerCase()], basis: `osm:operator:type=${ot}`, by: 'tag', osmId: m.id };
    }
    for (const m of members) {
      const op = clean(m.tags.operator);
      if (!op) continue;
      if (/government|directorate|department of health|ministry|municipal|\besic\b|employees'? state insurance|health (and|&) family welfare/i.test(op)) return { ownership: 'government', basis: `osm:operator=${op}`, by: 'tag', osmId: m.id };
      if (/^private$|\bpvt\b|private limited/i.test(op)) return { ownership: 'private', basis: `osm:operator=${op}`, by: 'tag', osmId: m.id };
      if (/^dr\.?\s/i.test(op)) return { ownership: 'private', basis: `osm:operator=${op} (individual practitioner)`, by: 'tag', osmId: m.id };
    }
    return null;
  })();
  if (cur && cur.authority === 'override') {
    const label = cur.label || cur.fullName || cur.key;
    const conflict = tagVerdict && tagVerdict.ownership !== cur.ownership ? `${tagVerdict.basis} (record ${tagVerdict.osmId})` : null;
    return {
      ownership: cur.ownership,
      basis: `curated: ${label} (public information; verify)${conflict ? ` — overrides ${conflict}` : ''}`,
      by: 'curated',
      conflict: conflict ? { osmTag: conflict, curated: cur.ownership, key: cur.key, basis: cur.basis } : null,
    };
  }
  if (tagVerdict) return tagVerdict;
  // (2) name rules: names of all named members first, then (facility-type rules only, not "Government") the
  // OSM description tag of the government health-facility import ("Primary Health Centre", "SubCentre", …)
  for (const rule of NAME_RULES) {
    for (const m of members) if (m.name && rule.re.test(m.name)) return { ownership: rule.ownership, basis: `name rule: "${rule.label}"`, by: 'name' };
  }
  for (const rule of NAME_RULES.slice(1, 6)) {
    for (const m of members) {
      if (m.name && m.tags.description && rule.re.test(m.tags.description)) return { ownership: rule.ownership, basis: `name rule: "${rule.label}" (OSM description tag)`, by: 'name' };
    }
  }
  if (cur) return { ownership: cur.ownership, basis: `curated: ${cur.label || cur.fullName || cur.key} (public information; verify)`, by: 'curated' };
  return { ownership: 'unknown', basis: 'unclassified', by: 'none' };
}

export function colorClassOf(ownership, isMedicalCollege) {
  if (ownership === 'government' || ownership === 'public_sector') return 'government';
  if (isMedicalCollege) return 'medicalCollege';
  if (ownership === 'private') return 'private';
  return 'other';
}

function richness(r) {
  const t = r.tags;
  let s = 0;
  if (t.wikidata) s += 4;
  if (r.geom.ring && r.name) s += 1.5;
  if (t.emergency) s += 0.5;
  if (t.operator || t['operator:type']) s += 0.5;
  if (addressOf(t)) s += 0.5;
  if (t.description) s += 0.5;
  if (r.name && /[A-Z]/.test(r.name)) s += 0.5;
  if (r.name && distinctiveTokens(nameTokens(r.name)).size) s += 1;
  if (r.name && r.name.length > 3) s += Math.min(1, r.name.length / 60);
  s += Object.keys(t).length * 0.02;
  return r.name ? s : -100;
}

/**
 * Build the hospitals dataset.
 * @param {{rawEls:object[], entranceEls:object[], curated:object, places:{nearest:Function, places:object[]}, region:{classify:Function}, fetchedAt:string}} p
 */
export function buildHospitals({ rawEls, entranceEls, curated, places, region, fetchedAt }) {
  const recs = rawEls.map(makeRecord);
  const exclusions = [];
  const exclude = (r, code, extra = {}) =>
    exclusions.push({
      osmId: r.id,
      name: r.name || clean(r.tags.name),
      lat: round6(r.geom.lat),
      lon: round6(r.geom.lon),
      reasonCode: code,
      reason: EXCLUSION_TEXT[code],
      tags: Object.fromEntries(['amenity', 'healthcare', 'healthcare:speciality', 'description', 'building'].filter((k) => r.tags[k]).map((k) => [k, r.tags[k]])),
      ...extra,
    });

  const inc = [];
  for (const r of recs) {
    const code = exclusionOf(r);
    if (code) exclude(r, code);
    else inc.push(r);
  }
  for (const r of inc) {
    r.isMC = mcFromText(r);
    r.type = facilityTypeOf(r, r.isMC);
  }
  const named = inc.filter((r) => r.name);
  const unnamed = inc.filter((r) => !r.name);
  const idx = new Map(inc.map((r, i) => [r.id, i]));
  const uf = new UnionFind(inc.length);
  const links = []; // {a,b,reason,distM}
  const containedButSeparate = [];
  const link = (a, b, reason, d) => {
    if (uf.union(idx.get(a.id), idx.get(b.id))) links.push({ a: a.id, b: b.id, reason, distM: Math.round(d) });
  };

  // ---- 2. dedup named records
  for (let i = 0; i < named.length; i++) {
    for (let j = i + 1; j < named.length; j++) {
      const a = named[i];
      const b = named[j];
      const d = recDist(a, b);
      const contained = (a.geom.ring && pointInRing(b.geom.lon, b.geom.lat, a.geom.ring)) || (b.geom.ring && pointInRing(a.geom.lon, a.geom.lat, b.geom.ring));
      const m = d <= 600 || PLACE_KEYED_TYPES.has(a.type) ? bestMatch(a, b) : null;
      if ((m === 'equal' || m === 'distinct') && d <= 250) link(a, b, contained ? 'same name; node inside footprint' : 'same normalised name within 250 m', d);
      else if (m === 'distinct' && d <= 500) link(a, b, 'same distinctive name within 500 m', d);
      else if (m === 'generic-subset' && d <= 100) link(a, b, 'generic name contained in the other name, within 100 m', d);
      else if (contained && m) link(a, b, 'node inside facility footprint (compatible name)', d);
      else if (a.type === b.type && PLACE_KEYED_TYPES.has(a.type) && placeKey(a) && placeKey(b) && placeKeyEqual(placeKey(a), placeKey(b)))
        link(a, b, `same government ${a.type.toUpperCase().replace('_', '-')} of the same place (one per place); records ${Math.round(d)} m apart`, d);
      else if (contained) containedButSeparate.push({ outer: a.geom.ring && pointInRing(b.geom.lon, b.geom.lat, a.geom.ring) ? a.id : b.id, inner: a.geom.ring && pointInRing(b.geom.lon, b.geom.lat, a.geom.ring) ? b.id : a.id, names: [a.name, b.name] });
    }
  }
  // curated required merges (ARCHITECTURE §4 lists them) — enforce + report if the rules above missed one
  const forcedMerges = [];
  for (const c of curated.entries) {
    const ids = (c.match.osmIds || []).filter((x) => idx.has(x));
    for (let k = 1; k < ids.length; k++) {
      const a = inc[idx.get(ids[0])];
      const b = inc[idx.get(ids[k])];
      if (uf.find(idx.get(a.id)) !== uf.find(idx.get(b.id))) {
        link(a, b, `curated: same institution (${c.key})`, recDist(a, b));
        forcedMerges.push({ key: c.key, a: a.id, b: b.id });
      }
    }
  }

  // ---- 3. unnamed records
  for (const u of unnamed) {
    let best = null;
    for (const n of named) {
      let d = Infinity;
      let why = null;
      if (u.geom.ring && pointInRing(n.geom.lon, n.geom.lat, u.geom.ring)) {
        d = 0;
        why = 'unnamed outline containing the named facility point';
      } else if (n.geom.ring && pointInRing(u.geom.lon, u.geom.lat, n.geom.ring)) {
        d = 0;
        why = 'unnamed object inside the named facility footprint';
      } else if (u.geom.ring) {
        d = distanceToRingM(n.geom.lon, n.geom.lat, u.geom.ring);
        why = 'unnamed outline within 25 m of the named facility point';
        if (d > 25) d = Infinity;
      }
      if (d < Infinity) {
        const score = d - (HOSPITAL_TYPES.has(n.type) ? 0.5 : 0);
        if (!best || score < best.score) best = { n, d, why, score };
      }
    }
    if (best) link(best.n, u, best.why, best.d);
    else exclude(u, 'unnamed_unidentifiable');
  }

  // ---- 4. groups → features
  const groups = new Map();
  for (const r of inc) {
    if (!r.name && !links.some((l) => l.b === r.id || l.a === r.id)) continue; // excluded unnamed
    const root = uf.find(idx.get(r.id));
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(r);
  }

  const entrances = entranceEls.map((el) => ({ id: osmId(el), el, lon: el.lon ?? (el.center && el.center.lon), lat: el.lat ?? (el.center && el.center.lat) }));
  const features = [];
  const mergedGroups = [];
  const ownershipConflicts = [];
  for (const members of groups.values()) {
    const cur = curatedFor(members, curated);
    let primary = null;
    if (cur && cur.required && cur.primaryOsmId) primary = members.find((m) => m.id === cur.primaryOsmId) || null;
    if (!primary) {
      const scored = members.map((m) => ({ m, s: richness(m) }));
      // place-keyed groups whose records are far apart: prefer the record nearest to the OSM place node
      const keyed = members.filter((m) => placeKey(m));
      let maxD = 0;
      for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) maxD = Math.max(maxD, recDist(members[i], members[j]));
      if (keyed.length >= 2 && maxD > 1000) {
        const key = placeKey(keyed[0]);
        const cand = places.places.filter((p) => {
          const pt = [...distinctiveTokens(nameTokens(p.name))];
          return pt.length && placeKeyEqual(pt, key);
        });
        if (cand.length) {
          let bestM = null;
          let bestD = Infinity;
          for (const m of keyed) for (const p of cand) {
            const d = haversineM(m.geom.lon, m.geom.lat, p.lon, p.lat);
            if (d < bestD) {
              bestD = d;
              bestM = m;
            }
          }
          const e = scored.find((x) => x.m === bestM);
          e.s += 10;
          e.placeNote = `kept the record nearest (${Math.round(bestD)} m) to the OSM place node "${cand[0].name}"`;
        }
      }
      scored.sort((x, y) => y.s - x.s || (x.m.id < y.m.id ? -1 : 1));
      primary = scored[0].m;
      primary.placeNote = scored[0].placeNote || null;
    }
    const others = members.filter((m) => m !== primary).sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || (a.id < b.id ? -1 : 1));
    const ordered = [primary, ...others];
    const isMC = cur && typeof cur.isMedicalCollege === 'boolean' ? cur.isMedicalCollege : ordered.some((m) => m.isMC);
    const own = ownershipOf(ordered, cur);
    if (own.conflict) ownershipConflicts.push({ id: `H-${primary.id}`, ...own.conflict });
    const ownership = own.ownership === 'unknown' && isMC ? 'medical_college' : own.ownership;
    const facilityType = facilityTypeOf(primary, isMC);
    let category = HOSPITAL_TYPES.has(facilityType) || (facilityType === 'esi' && /hospital/i.test(primary.name)) ? 'hospital' : 'medical_facility';
    const lon = primary.geom.lon;
    const lat = primary.geom.lat;

    // footprint: primary ring, else a merged outline containing / nearest (≤ 30 m) the primary point
    let fpRec = primary.geom.ring ? primary : null;
    if (!fpRec) {
      let bd = 30.0001;
      for (const m of others) {
        if (!m.geom.ring) continue;
        const d = distanceToRingM(lon, lat, m.geom.ring);
        if (d < bd) {
          bd = d;
          fpRec = m;
        }
      }
    }
    const footprint = fpRec ? simplifyRing(fpRec.geom.ring, 60, 0.25) : null;

    const linkNotes = links.filter((l) => members.some((m) => m.id === l.a) && members.some((m) => m.id === l.b));
    const dedupNote = others.length
      ? `Merged ${members.length} OSM records of one facility (primary ${primary.id}${primary.placeNote ? `; ${primary.placeNote}` : ''}): ` +
        linkNotes.map((l) => `${l.a}+${l.b} — ${l.reason}${l.distM ? ` (${l.distM} m)` : ''}`).join('; ')
      : null;
    if (others.length)
      mergedGroups.push({
        id: `H-${primary.id}`,
        name: primary.name,
        members: ordered.map((m) => ({ osmId: m.id, name: m.name, lat: round6(m.geom.lat), lon: round6(m.geom.lon), distanceFromPrimaryM: Math.round(haversineM(lon, lat, m.geom.lon, m.geom.lat)) })),
        links: linkNotes,
      });

    const pick = (k) => {
      for (const m of ordered) if (clean(m.tags[k])) return clean(m.tags[k]);
      return null;
    };
    let address = null;
    for (const m of ordered) {
      address = addressOf(m.tags);
      if (address) break;
    }
    const emergencyTag = ordered.some((m) => m.tags.emergency === 'yes') ? 'yes' : pick('emergency');
    const bedsTag = pick('beds');
    const osmBeds = bedsTag && /^\d+$/.test(bedsTag) ? Number(bedsTag) : null;
    const lifecycle = ordered.some((m) => Object.keys(m.tags).some((k) => /^(disused|abandoned|was|demolished|removed|construction|proposed)(:|$)/.test(k)));
    const place = places.nearest(lon, lat);
    const id = `H-${primary.id}`;
    const tier = cur && cur.required ? 'major' : category === 'hospital' ? 'secondary' : 'local';

    // emergency-ward entrances: inside this facility's footprint(s) or ≤ 400 m from a hospital with a footprint
    const myEntrances = [];
    for (const e of entrances) {
      if (e.assigned) continue;
      const inside = members.some((m) => m.geom.ring && pointInRing(e.lon, e.lat, m.geom.ring));
      if (inside) {
        e.assigned = id;
        myEntrances.push(e);
      }
    }

    const props = {
      id,
      osmId: primary.id,
      name: cur && cur.required ? cur.fullName : primary.name,
      osmName: clean(primary.tags.name),
      shortName: cur && cur.required ? cur.shortName : clean(primary.tags.short_name) ? clean(primary.tags.short_name).split(';')[0] : primary.name,
      nameLocal: clean(primary.tags['name:ta']) || pick('name:ta') || clean(primary.tags['name:fr']) || null,
      category,
      facilityType,
      ownership,
      isMedicalCollege: !!isMC,
      colorClass: colorClassOf(ownership, isMC),
      classificationBasis: own.basis,
      latitude: round6(lat),
      longitude: round6(lon),
      address,
      area: place ? place.name : null,
      region: region.classify(lon, lat),
      status: lifecycle ? 'listed with an OSM lifecycle tag (verify)' : 'active',
      statusBasis: lifecycle ? 'OSM lifecycle tag present' : 'listed as operating in source (no OSM lifecycle tag)',
      emergencyAccess: emergencyTag === 'yes' ? 'open' : emergencyTag === 'no' ? 'no emergency department' : 'unknown',
      specialties: specialtiesOf(ordered),
      source: `OpenStreetMap (ODbL) ${primary.el.type} ${primary.el.id}`,
      osmIdsMerged: ordered.map((m) => m.id),
      dedupNote,
      tier,
      curatedKey: cur && cur.required ? cur.key : null,
      locationSource: primary.geom.locationSource,
      footprint,
      footprintAreaM2: fpRec ? Math.round(fpRec.geom.areaM2) : 0,
      footprintKind: fpRec ? fpRec.footprintKind : null,
      footprintSource: fpRec ? fpRec.id : null,
      phone: pick('phone') || pick('contact:phone'),
      website: pick('website') || pick('contact:website'),
      // operator = the OSM tag only (REAL); the curated table's operator name is kept apart (CONFIGURED, public
      // information) so a curated value is never presented as source data
      operator: pick('operator'),
      operatorCurated: cur ? cur.operatorName || null : null,
      operatorType: pick('operator:type'),
      emergency: emergencyTag || null,
      osmBeds,
      healthcareSpeciality: pick('healthcare:speciality'),
      emergencyEntrances: myEntrances.map((e) => ({ osmId: e.id, name: clean(e.el.tags.name), services: clean(e.el.tags.emergency_ward_entrance), lon: round6(e.lon), lat: round6(e.lat) })),
      wikidata: pick('wikidata'),
      nameNote: primary.nameNote || null,
      fetchedAt,
    };
    features.push({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [props.longitude, props.latitude] }, properties: props, _members: members });
  }

  // entrances not inside any footprint: nearest hospital-category facility within 400 m
  for (const e of entrances) {
    if (e.assigned) continue;
    let best = null;
    let bd = 400;
    for (const f of features) {
      if (f.properties.category !== 'hospital') continue;
      const d = haversineM(e.lon, e.lat, f.properties.longitude, f.properties.latitude);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    if (best) {
      e.assigned = best.id;
      best.properties.emergencyEntrances.push({ osmId: e.id, name: clean(e.el.tags.name), services: clean(e.el.tags.emergency_ward_entrance), lon: round6(e.lon), lat: round6(e.lat) });
    }
  }
  const entranceReport = entrances.map((e) => ({
    osmId: e.id,
    name: clean(e.el.tags.name),
    lat: round6(e.lat),
    lon: round6(e.lon),
    reasonCode: 'emergency_ward_entrance',
    reason: EXCLUSION_TEXT.emergency_ward_entrance,
    attachedTo: e.assigned || null,
    sourceDataset: 'facilities',
  }));

  // order: the seven required (curated order), then hospitals, then other facilities, by name
  const reqOrder = curated.entries.filter((c) => c.required).map((c) => c.key);
  const tierRank = { major: 0, secondary: 1, local: 2 };
  features.sort((a, b) => {
    const pa = a.properties;
    const pb = b.properties;
    if (pa.tier !== pb.tier) return tierRank[pa.tier] - tierRank[pb.tier];
    if (pa.tier === 'major') return reqOrder.indexOf(pa.curatedKey) - reqOrder.indexOf(pb.curatedKey);
    return pa.name.localeCompare(pb.name, 'en') || (pa.id < pb.id ? -1 : 1);
  });

  return { features, exclusions, entranceReport, mergedGroups, links, forcedMerges, containedButSeparate, ownershipConflicts, records: recs };
}
