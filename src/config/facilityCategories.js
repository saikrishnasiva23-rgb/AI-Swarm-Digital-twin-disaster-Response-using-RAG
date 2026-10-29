/**
 * THE single facility category -> colour mapping (docs/REQUIREMENTS_FACILITIES_FOUR_CATEGORIES.md, ARCHITECTURE 24).
 * Every facility marker, legend swatch, filter dot and list item takes its colour from here and ONLY from here.
 * The colour depends on the category alone — never on ownership, type, name, size or status.
 */
export const FACILITY_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'hospital', label: 'Hospitals', legendLabel: 'Hospitals', color: '#ef4444', glyph: 'cross' }),
  Object.freeze({ id: 'fire', label: 'Fire Stations', legendLabel: 'Fire Stations', color: '#f97316', glyph: 'flame' }),
  Object.freeze({ id: 'shelter', label: 'Emergency Shelters & Relief Centres', legendLabel: 'Emergency Shelters', color: '#2563eb', glyph: 'house' }),
  Object.freeze({ id: 'rescue', label: 'Rescue Centres & Points', legendLabel: 'Rescue Centres', color: '#9333ea', glyph: 'lifering' }),
  Object.freeze({ id: 'medical', label: 'Medical Assistance Points', legendLabel: 'Medical Assistance', color: '#10b981', glyph: 'plus' }),
]);

export const FACILITY_CATEGORY_IDS = FACILITY_CATEGORIES.map((c) => c.id);

const BY_ID = new Map(FACILITY_CATEGORIES.map((c) => [c.id, c]));

/** Category definition for an id, or null. */
export function getFacilityCategory(id) {
  return BY_ID.get(id) || null;
}

/**
 * Colour of a facility: looks ONLY at facility.category. Returns null for an unknown category (callers report it).
 * @param {{category:string}} facility
 */
export function getFacilityColor(facility) {
  const c = facility && BY_ID.get(facility.category);
  return c ? c.color : null;
}
