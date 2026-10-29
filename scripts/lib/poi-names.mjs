/**
 * poi-names.mjs — facility-name normalisation and similarity (DATA-BUILD-POI, ARCHITECTURE §21.2 DEDUP).
 *
 * normaliseName(s)   lower-case, diacritics stripped, '&' → 'and', possessive "'s" dropped, punctuation → space,
 *                    synonyms unified (Govt/Gov/Gouvernement → government, Hosp/Hospitals/Hôpital/hospitel →
 *                    hospital, Center → centre, St → saint, Docteur/Doctor → dr, Clinique → clinic,
 *                    PHC → primary health centre, CHC → community health centre, UPHC → urban primary health
 *                    centre, Sub Centre/Sub-Centre → subcentre, "primary health care" → primary health centre),
 *                    stop words and the city names Puducherry/Pondicherry/Pondy removed.
 * nameTokens(s)      Set of normalised tokens.
 * distinctiveTokens(set)  tokens that are not GENERIC facility words (hospital, clinic, centre, government…).
 * nameMatch(a, b)    'equal' (same tokens, or same up to tokenSimilar spelling variants) | 'distinct' (same
 *                    distinctive tokens / distinctive subset) | 'generic-subset'
 *                    (a generic name such as "General Hospital" contained in the other) | null
 * tokenSimilar(a, b) spelling-variant test for place tokens (edit distance ≤ 1 for ≥ 6 letters, ≤ 2 for ≥ 10).
 */

const SYNONYMS = new Map(
  Object.entries({
    govt: 'government',
    gov: 'government',
    gouvernement: 'government',
    goverment: 'government',
    hosp: 'hospital',
    hospitals: 'hospital',
    hospitel: 'hospital',
    hopital: 'hospital',
    center: 'centre',
    centers: 'centre',
    centres: 'centre',
    st: 'saint',
    docteur: 'dr',
    doctor: 'dr',
    clinique: 'clinic',
    clinics: 'clinic',
    pvt: 'private',
    ltd: 'limited',
    speciality: 'specialty',
    specialities: 'specialty',
    multispeciality: 'multispecialty',
    dispensory: 'dispensary',
    healthcare: 'health',
    genral: 'general',
    parc: 'park',
    jardin: 'garden',
    plage: 'beach',
    eglise: 'church',
    kovil: 'temple',
    koil: 'temple',
  }),
);

const STOP = new Set(['and', 'of', 'the', 'a', 'de', 'du', 'la', 'le', 'puducherry', 'pondicherry', 'pondichery', 'pondichéry', 'puduchery', 'pondy', 'private', 'limited', 'india']);

/** Words that describe a facility class rather than identify a facility. */
export const GENERIC = new Set([
  'hospital', 'clinic', 'centre', 'health', 'care', 'medical', 'government', 'general', 'primary', 'community',
  'urban', 'rural', 'subcentre', 'sub', 'institute', 'research', 'college', 'dr', 'nursing', 'home', 'multispecialty',
  'specialty', 'polyclinic', 'dispensary', 'unit', 'new', 'city', 'district', 'mother', 'child', 'children', 'women',
  'maternity', 'eye', 'dental', 'esi', 'chc', 'phc', 'uphc', 'and', 'trust', 'memorial', 'sri', 'shri', 'sree',
  'saint', 'speciality', 'centre', 'diabetes', 'ortho', 'homeo', 'siddha', 'park', 'garden',
  'beach', 'temple', 'church', 'statue', 'museum',
]);

/** Facility-class words: two names whose class words differ (both having some) denote different facilities. */
const CLASS_WORDS = new Set([
  'dental', 'eye', 'chest', 'maternity', 'women', 'child', 'children', 'nursing', 'homeo', 'siddha', 'ayurveda',
  'esi', 'subcentre', 'primary', 'community', 'medical', 'ortho', 'diabetes',
]);

/** @param {string} s */
export function normaliseName(s) {
  if (!s) return '';
  let t = String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]s\b/g, '')
    .replace(/\bsub[\s-]+cent(re|er)\b/g, ' subcentre ')
    .replace(/\bprimary health care\b/g, ' primary health centre ')
    .replace(/[^a-z0-9஀-௿]+/g, ' ');
  t = t
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SYNONYMS.get(w) || w)
    .join(' ');
  t = t
    .replace(/\buphc\b/g, 'urban primary health centre')
    .replace(/\bphc\b/g, 'primary health centre')
    .replace(/\bchc\b/g, 'community health centre')
    .replace(/\bjosephs\b/g, 'joseph');
  return t
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .join(' ');
}

/** @returns {Set<string>} */
export function nameTokens(s) {
  return new Set(normaliseName(s).split(' ').filter(Boolean));
}

/** @param {Set<string>} set */
export function distinctiveTokens(set) {
  return new Set([...set].filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w)));
}

const subset = (a, b) => [...a].every((x) => b.has(x));
const eqSet = (a, b) => a.size === b.size && subset(a, b);

/**
 * Similarity class of two facility names.
 * @returns {'equal'|'distinct'|'generic-subset'|null}
 */
export function nameMatch(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.size || !tb.size) return null;
  if (eqSet(ta, tb)) return 'equal';
  // whole names equal up to spelling / possessive-plural variants of long tokens ("Mother's Flower Garden" ~
  // "Mothers Flower Garden", "Tiruvakkarai" ~ "Thiruvakkarai"); short tokens (< 6 letters) must match exactly
  if (fuzzySetEqual(ta, tb)) return 'equal';
  const ca = new Set([...ta].filter((w) => CLASS_WORDS.has(w)));
  const cb = new Set([...tb].filter((w) => CLASS_WORDS.has(w)));
  if (ca.size && cb.size && !eqSet(ca, cb)) return null; // e.g. "PHC Sorapet" vs "SubCentre Sorapet"
  const da = distinctiveTokens(ta);
  const db = distinctiveTokens(tb);
  if (da.size && db.size) {
    if (eqSet(da, db) || fuzzySetEqual(da, db)) return 'distinct';
    const small = da.size <= db.size ? [da, ta, tb] : [db, tb, ta];
    // distinctive subset ("Arokya Clinic" ⊂ "Arokya Clinic (Dr Kiruthika)") only when the whole name is a subset too
    if (subset(small[0], da === small[0] ? db : da) && subset(small[1], small[2])) return 'distinct';
    return null;
  }
  const small = ta.size <= tb.size ? ta : tb;
  const big = small === ta ? tb : ta;
  if (small.size >= 2 && subset(small, big) && distinctiveTokens(small).size === 0) return 'generic-subset';
  return null;
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}

/** Spelling-variant test for place-name tokens (e.g. abishekapakkam ~ abishegapakkam, murugapakkam ~ murungapakkam). */
export function tokenSimilar(a, b) {
  if (a === b) return true;
  const L = Math.min(a.length, b.length);
  if (L < 6) return false;
  const lim = L >= 10 ? 2 : 1;
  return Math.abs(a.length - b.length) <= lim && editDistance(a, b) <= lim;
}

/** Two token sets equal up to spelling variants (every token has a similar partner both ways). */
export function fuzzySetEqual(a, b) {
  if (!a.size || a.size !== b.size) return false;
  const B = [...b];
  return [...a].every((x) => B.some((y) => tokenSimilar(x, y))) && B.every((y) => [...a].some((x) => tokenSimilar(x, y)));
}
