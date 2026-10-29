/**
 * Precise geographic distance and spatial ranking utilities (Haversine formula).
 * Operates on WGS84 degrees longitude and latitude.
 */

const EARTH_RADIUS_M = 6371008.8;

/**
 * Calculate the great-circle distance between two points in meters using the Haversine formula.
 * @param {number} lon1
 * @param {number} lat1
 * @param {number} lon2
 * @param {number} lat2
 * @returns {number} distance in meters
 */
export function haversineDistanceM(lon1, lat1, lon2, lat2) {
  if (!Number.isFinite(lon1) || !Number.isFinite(lat1) || !Number.isFinite(lon2) || !Number.isFinite(lat2)) {
    return Infinity;
  }
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const lat1Rad = lat1 * toRad;
  const lat2Rad = lat2 * toRad;

  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1Rad) * Math.cos(lat2Rad) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Format distance in a human-readable form (e.g., "450 m" or "3.2 km").
 * @param {number} meters
 * @returns {string}
 */
export function formatDistance(meters) {
  if (!Number.isFinite(meters) || meters < 0) return 'unknown distance';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Calculate initial compass bearing from point 1 to point 2 in degrees (0..360).
 * @param {number} lon1
 * @param {number} lat1
 * @param {number} lon2
 * @param {number} lat2
 * @returns {number} bearing in degrees (0 = North, 90 = East, 180 = South, 270 = West)
 */
export function compassBearing(lon1, lat1, lon2, lat2) {
  const toRad = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * toRad) * Math.cos(lat2 * toRad);
  const x = Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad) -
            Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos((lon2 - lon1) * toRad);
  const deg = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  return deg;
}

/**
 * Convert bearing in degrees to 8-point compass direction abbreviation.
 * @param {number} deg
 * @returns {string}
 */
export function compassDirection(deg) {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return points[idx];
}
