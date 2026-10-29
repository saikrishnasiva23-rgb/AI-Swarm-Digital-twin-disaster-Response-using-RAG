/**
 * Navigation math helpers (Cesium 1.146). Pure functions + small Cesium vector maths; no DOM, no viewer state.
 * Conventions: heading is clockwise from north (radians), pitch is negative when looking DOWN (Cesium convention),
 * "range" is the straight-line distance camera -> view target (a point on the ground).
 */
import * as Cesium from 'cesium';

const { Cartesian3, Cartesian4, Matrix4, Transforms, Cartographic, Ellipsoid } = Cesium;

export const DEG = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Wrap an angle to (-PI, PI]. */
export function wrapPi(a) {
  const t = a % (2 * Math.PI);
  if (t > Math.PI) return t - 2 * Math.PI;
  if (t <= -Math.PI) return t + 2 * Math.PI;
  return t;
}

/** Shortest signed delta from angle `from` to angle `to` (radians). */
export function shortestAngleDelta(from, to) {
  return wrapPi(to - from);
}

/** Smooth ease-in-out (cubic). */
export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Ease-out (quartic): fast start, soft landing — good for button zooms. */
export function easeOutQuart(t) {
  return 1 - Math.pow(1 - t, 4);
}

/** East / north / up unit vectors (ECEF) at a position on the globe. */
export function enuAxes(position, result = {}) {
  const m = Transforms.eastNorthUpToFixedFrame(position, Ellipsoid.WGS84, new Matrix4());
  const col = (i) => {
    const c4 = Matrix4.getColumn(m, i, new Cartesian4());
    return Cartesian3.normalize(new Cartesian3(c4.x, c4.y, c4.z), new Cartesian3());
  };
  result.east = col(0);
  result.north = col(1);
  result.up = col(2);
  return result;
}

/** Horizontal forward and right unit vectors for a camera looking along `heading` at `target`. */
export function groundDirections(target, heading) {
  const { east, north } = enuAxes(target);
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  // forward = sin(h)*east + cos(h)*north ; right = cos(h)*east - sin(h)*north
  const forward = Cartesian3.add(Cartesian3.multiplyByScalar(east, s, new Cartesian3()), Cartesian3.multiplyByScalar(north, c, new Cartesian3()), new Cartesian3());
  const right = Cartesian3.subtract(Cartesian3.multiplyByScalar(east, c, new Cartesian3()), Cartesian3.multiplyByScalar(north, s, new Cartesian3()), new Cartesian3());
  return { forward, right };
}

/**
 * Move `target` along the ground by (dForward, dRight) metres relative to the camera heading, then re-seat it on the
 * terrain using `heightAt(lonRad, latRad)` (returns metres or undefined to keep the height unchanged).
 */
export function offsetTarget(target, heading, dForward, dRight, heightAt) {
  const { forward, right } = groundDirections(target, heading);
  const moved = Cartesian3.clone(target);
  Cartesian3.add(moved, Cartesian3.multiplyByScalar(forward, dForward, new Cartesian3()), moved);
  Cartesian3.add(moved, Cartesian3.multiplyByScalar(right, dRight, new Cartesian3()), moved);
  const carto = Cartographic.fromCartesian(moved);
  if (!carto) return moved;
  const h = heightAt ? heightAt(carto.longitude, carto.latitude) : undefined;
  if (Number.isFinite(h)) carto.height = h;
  return Cartographic.toCartesian(carto, Ellipsoid.WGS84, new Cartesian3());
}

/** Ground metres covered by one screen pixel at distance `range` for the camera's vertical field of view. */
export function metersPerPixel(fovy, range, canvasHeightPx) {
  return (2 * range * Math.tan(fovy / 2)) / Math.max(1, canvasHeightPx);
}

/** Distance-aware pan step: a fraction of the current range, never absurdly small or huge. */
export function panStepMeters(range, fraction) {
  return clamp(range * fraction, 8, 60000);
}

/** Target (lon,lat,height) -> Cartesian3, degrees in. */
export function cartesianFromDegrees(lon, lat, height = 0) {
  return Cartesian3.fromDegrees(lon, lat, height);
}

/** Linear interpolation of two Cartesian3 points followed by projection back onto the surface height line (cartographic lerp). */
export function lerpTarget(a, b, t) {
  const ca = Cartographic.fromCartesian(a);
  const cb = Cartographic.fromCartesian(b);
  if (!ca || !cb) return Cartesian3.lerp(a, b, t, new Cartesian3());
  const lon = ca.longitude + shortestAngleDelta(ca.longitude, cb.longitude) * t;
  const lat = ca.latitude + (cb.latitude - ca.latitude) * t;
  const h = ca.height + (cb.height - ca.height) * t;
  return Cartesian3.fromRadians(lon, lat, h);
}

/** Clamp a camera's cartographic position into a geographic box (degrees) — soft guard against drifting to unusable places. */
export function clampToBounds(carto, bounds) {
  if (!bounds) return false;
  const lonMin = bounds.west * DEG;
  const lonMax = bounds.east * DEG;
  const latMin = bounds.south * DEG;
  const latMax = bounds.north * DEG;
  let changed = false;
  if (carto.longitude < lonMin) { carto.longitude = lonMin; changed = true; }
  if (carto.longitude > lonMax) { carto.longitude = lonMax; changed = true; }
  if (carto.latitude < latMin) { carto.latitude = latMin; changed = true; }
  if (carto.latitude > latMax) { carto.latitude = latMax; changed = true; }
  return changed;
}
