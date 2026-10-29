import { describe, it, expect } from 'vitest';
import { haversineDistanceM, formatDistance, compassBearing, compassDirection } from '../src/geo/distance.js';

describe('geographic distance utilities', () => {
  it('calculates zero distance for identical coordinates', () => {
    expect(haversineDistanceM(79.8083, 11.9416, 79.8083, 11.9416)).toBe(0);
  });

  it('calculates realistic distance across Puducherry', () => {
    // JIPMER [79.802, 11.954] to Promenade Beach [79.836, 11.933] is roughly 4-5 km
    const d = haversineDistanceM(79.802, 11.954, 79.836, 11.933);
    expect(d).toBeGreaterThan(4000);
    expect(d).toBeLessThan(5500);
    expect(formatDistance(d)).toMatch(/^[45]\.\d km$/);
  });

  it('formats meters and kilometers correctly', () => {
    expect(formatDistance(350)).toBe('350 m');
    expect(formatDistance(2450)).toBe('2.5 km');
    expect(formatDistance(-1)).toBe('unknown distance');
  });

  it('calculates compass bearing and cardinal direction', () => {
    // Due North
    const bNorth = compassBearing(79.8, 11.9, 79.8, 12.0);
    expect(bNorth).toBeCloseTo(0, 0);
    expect(compassDirection(bNorth)).toBe('N');

    // Due East
    const bEast = compassBearing(79.8, 11.9, 79.9, 11.9);
    expect(bEast).toBeCloseTo(90, 0);
    expect(compassDirection(bEast)).toBe('E');
  });
});
