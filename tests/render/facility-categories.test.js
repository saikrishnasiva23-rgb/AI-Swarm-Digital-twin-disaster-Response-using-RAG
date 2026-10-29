// The single facility category -> colour mapping: colour depends ONLY on the category.
import { describe, it, expect } from 'vitest';
import { FACILITY_CATEGORIES, FACILITY_CATEGORY_IDS, getFacilityColor, getFacilityCategory } from '../../src/config/facilityCategories.js';

describe('facility categories', () => {
  it('has exactly the five categories with the required colors', () => {
    expect(FACILITY_CATEGORY_IDS).toEqual(['hospital', 'fire', 'shelter', 'rescue', 'medical']);
    const colours = Object.fromEntries(FACILITY_CATEGORIES.map((c) => [c.id, c.color]));
    expect(colours).toEqual({
      hospital: '#ef4444',
      fire: '#f97316',
      shelter: '#2563eb',
      rescue: '#9333ea',
      medical: '#10b981',
    });
    expect(new Set(Object.values(colours)).size).toBe(5);
  });

  it('gives every hospital the same red whatever its ownership, type, name or status', () => {
    const variants = [
      { ownership: 'government', type: 'General hospital', name: 'JIPMER', status: 'ACTIVE' },
      { ownership: 'private', type: 'Medical college hospital', name: 'PIMS', status: 'UNAVAILABLE' },
      { ownership: 'private', type: 'Specialty hospital', name: 'Apollo', status: 'LIMITED' },
    ];
    for (const v of variants) expect(getFacilityColor({ category: 'hospital', ...v })).toBe('#ef4444');
  });

  it('maps the other categories to their single colour and rejects unknown ones', () => {
    expect(getFacilityColor({ category: 'fire', status: 'BUSY' })).toBe('#f97316');
    expect(getFacilityColor({ category: 'rescue', ownership: 'government' })).toBe('#9333ea');
    expect(getFacilityColor({ category: 'shelter', capacity: 500 })).toBe('#2563eb');
    expect(getFacilityColor({ category: 'medical', type: 'Clinic' })).toBe('#10b981');
    expect(getFacilityColor({ category: 'emergency_response' })).toBeNull();
    expect(getFacilityColor(null)).toBeNull();
    expect(getFacilityCategory('shelter').legendLabel).toBe('Emergency Shelters');
  });
});
