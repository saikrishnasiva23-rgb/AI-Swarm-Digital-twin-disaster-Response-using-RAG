/**
 * NavigationController — professional, never-locked 3D navigation for the EXISTING Cesium viewer.
 *
 * INPUT MAPPING (Google Earth / GIS Standard):
 *   LEFT drag            -> Pan / move smoothly across the map
 *   RIGHT drag           -> Free 3D orbit (horizontal = heading, vertical = tilt)
 *   SHIFT + LEFT drag    -> Free 3D orbit (for trackpads without right click)
 *   CTRL + LEFT drag     -> Free 3D orbit & tilt
 *   WHEEL                -> Smooth zoom in / out
 *   MIDDLE drag          -> Tilt / pan
 *   TOUCH                -> 1 finger pan; 2 fingers: pinch = zoom, twist = rotate, move = pan
 *
 * GUARANTEES:
 *   - Camera never locks or freezes during rotation gestures.
 *   - `_enforceLimits` never interrupts active mouse drags or animations.
 *   - Infallible `_pickCenter` never returns NaN or sky points.
 *   - Both Clockwise and Anticlockwise rotation controls supported.
 *   - Reset North and Reset Top-Down view supported.
 */
import * as Cesium from 'cesium';
import {
  DEG,
  clamp,
  shortestAngleDelta,
  easeInOutCubic,
  easeOutQuart,
  offsetTarget,
  metersPerPixel,
  panStepMeters,
  lerpTarget,
  clampToBounds,
} from './viewMath.js';

const {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Ellipsoid,
  HeadingPitchRange,
  BoundingSphere,
  Matrix4,
  CameraEventType,
  KeyboardEventModifier,
  ScreenSpaceEventType,
  IntersectionTests,
  Ray,
  EasingFunction,
} = Cesium;

const scratchCarto = new Cartographic();
const scratchGroundCarto = new Cartographic();
const scratchCenterPixel = new Cartesian2();

export const NAV_DEFAULTS = Object.freeze({
  /** Original professional city-level viewpoint (RESET VIEW). */
  initialView: { lon: 79.8165, lat: 11.9416, range: 5200, headingDeg: 0, pitchDeg: -45 },
  /** FOCUS PUDUCHERRY: city-level perspective centred on Puducherry. */
  focusView: { lon: 79.8083, lat: 11.9416, range: 4300, headingDeg: 0, pitchDeg: -48 },
  limits: {
    minRange: 40,
    maxRange: 650000,
    minPitchDeg: -89,
    maxPitchDeg: -8,
    minClearanceM: 14,
    /** soft geographic guard (degrees) */
    bounds: { west: 77.0, south: 9.0, east: 83.0, north: 15.0 },
  },
  zoomStepFactor: 0.65,
  tiltStepDeg: 10,
  rotateStepDeg: 20,
  panStepFraction: 0.22,
  rotateDegPerSec: 12,
  buttonAnimSec: 0.35,
  flightSec: 2.2,
  holdRepeatMs: 140,
  groundHeight: null,
});

const isTypingTarget = (t) => {
  if (!t || !t.tagName) return false;
  const tag = t.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable === true;
};

function merge(base, extra) {
  const out = {};
  for (const k of Object.keys(base)) {
    const b = base[k];
    const e = extra ? extra[k] : undefined;
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? { ...b, ...(e || {}) } : e !== undefined ? e : b;
  }
  if (extra) for (const k of Object.keys(extra)) if (!(k in out)) out[k] = extra[k];
  return out;
}

export class NavigationController {
  /**
   * @param {Cesium.Viewer} viewer
   * @param {object} [options]
   */
  constructor(viewer, options = {}) {
    this.viewer = viewer;
    this.scene = viewer.scene;
    this.camera = viewer.scene.camera;
    this.canvas = viewer.scene.canvas;
    this.opts = merge(NAV_DEFAULTS, options);
    this._listeners = new Map();
    this._anim = null;
    this._rotating = false;
    this._rotateDirection = 1; // 1 = clockwise, -1 = anticlockwise
    this._rotateTarget = null;
    this._pausedUntil = 0;
    this._activePointers = 0;
    this._limitsSuspended = false;
    this._flightActive = false;
    this._lastTarget = null;
    this._lastNow = performance.now();
    this._lastEmit = 0;
    this._lastHeadingEmit = NaN;
    this._removers = [];
    this._disposed = false;

    this._configureInputs();
    this._installHandlers();
    this.touch = new TouchGestures(this);
  }

  // ───────────────────────── events ─────────────────────────
  on(evt, cb) {
    if (!this._listeners.has(evt)) this._listeners.set(evt, new Set());
    this._listeners.get(evt).add(cb);
    return () => this._listeners.get(evt)?.delete(cb);
  }

  _emit(evt, payload) {
    const set = this._listeners.get(evt);
    if (!set) return;
    for (const cb of set) {
      try { cb(payload); } catch (e) { console.warn('[nav] listener error', e); }
    }
  }

  // ───────────────────────── configuration ─────────────────────────
  _configureInputs() {
    const c = this.scene.screenSpaceCameraController;
    const L = this.opts.limits;
    c.enableInputs = true;
    c.enableRotate = true;
    c.enableTranslate = true;
    c.enableZoom = true;
    c.enableTilt = true;
    c.enableLook = true;

    // LEFT_DRAG = smooth pan / translate across the terrain
    c.translateEventTypes = [CameraEventType.LEFT_DRAG, CameraEventType.MIDDLE_DRAG];

    // RIGHT_DRAG or SHIFT+LEFT = free 3D orbit (heading + pitch)
    c.rotateEventTypes = [
      CameraEventType.RIGHT_DRAG,
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.SHIFT },
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.CTRL },
    ];

    // MIDDLE_DRAG or CTRL+RIGHT = tilt
    c.tiltEventTypes = [
      CameraEventType.MIDDLE_DRAG,
      { eventType: CameraEventType.RIGHT_DRAG, modifier: KeyboardEventModifier.CTRL },
    ];

    // WHEEL or PINCH = zoom
    c.zoomEventTypes = [CameraEventType.WHEEL, CameraEventType.PINCH];

    // ALT+LEFT = look around from position
    c.lookEventTypes = [{ eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.ALT }];

    // Smooth inertia and bounds
    c.zoomFactor = 3.0;
    c.inertiaSpin = 0.85;
    c.inertiaTranslate = 0.85;
    c.inertiaZoom = 0.78;
    c.minimumZoomDistance = Math.max(20, L.minRange * 0.6);
    c.maximumZoomDistance = L.maxRange;
    c.enableCollisionDetection = true;

    const handler = this.viewer.screenSpaceEventHandler || this.viewer.cesiumWidget?.screenSpaceEventHandler;
    if (handler) {
      try { handler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK); } catch { /* not set */ }
    }
  }

  _installHandlers() {
    const onPre = () => this._onPreRender();
    this.scene.preRender.addEventListener(onPre);
    this._removers.push(() => this.scene.preRender.removeEventListener(onPre));

    const canvas = this.canvas;
    const down = () => { this._activePointers++; this._userActive(); };
    const up = () => { this._activePointers = Math.max(0, this._activePointers - 1); this._userEnded(); };
    const wheel = (e) => {
      this._userActive();
      this._userEnded();
      if (e.shiftKey && !e.ctrlKey) {
        e.preventDefault();
        const v = this.readView();
        const px = metersPerPixel(this.camera.frustum.fovy ?? 1, v.range, canvas.clientHeight);
        const t = offsetTarget(v.target, v.heading, -(e.deltaY || 0) * px * 0.6, (e.deltaX || 0) * px * 0.6, (lon, lat) => this._groundHeightRad(lon, lat));
        this.applyView(t, v.heading, v.pitch, v.range);
      }
    };

    canvas.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    canvas.addEventListener('wheel', wheel, { passive: false, capture: true });
    this._removers.push(() => {
      canvas.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      canvas.removeEventListener('wheel', wheel, { capture: true });
    });

    const key = (e) => this._onKeyDown(e);
    window.addEventListener('keydown', key);
    this._removers.push(() => window.removeEventListener('keydown', key));
  }

  dispose() {
    this._disposed = true;
    this.touch?.dispose();
    this._removers.forEach((r) => { try { r(); } catch { /* ignore */ } });
    this._removers = [];
    this._listeners.clear();
  }

  // ───────────────────────── limits ─────────────────────────
  suspendLimits(on) {
    this._limitsSuspended = !!on;
    const c = this.scene.screenSpaceCameraController;
    c.maximumZoomDistance = on ? Number.POSITIVE_INFINITY : this.opts.limits.maxRange;
  }

  setLimits(patch) {
    Object.assign(this.opts.limits, patch);
    this.scene.screenSpaceCameraController.maximumZoomDistance = this._limitsSuspended ? Number.POSITIVE_INFINITY : this.opts.limits.maxRange;
  }

  _groundHeightRad(lonRad, latRad) {
    const g = this.scene.globe;
    if (g) {
      scratchGroundCarto.longitude = lonRad;
      scratchGroundCarto.latitude = latRad;
      scratchGroundCarto.height = 0;
      const h = g.getHeight(scratchGroundCarto);
      if (Number.isFinite(h) && h > -1500 && h < 9000) return h;
    }
    if (this.opts.groundHeight) {
      const h = this.opts.groundHeight(lonRad / DEG, latRad / DEG);
      if (Number.isFinite(h)) return h;
    }
    return 0;
  }

  /**
   * Enforces safety bounds only when user is NOT actively dragging or animating.
   * Never interrupts active gesture interactions.
   */
  _enforceLimits() {
    if (this._limitsSuspended || this._flightActive || this._activePointers > 0 || this._anim) return;
    const L = this.opts.limits;
    const cam = this.camera;
    const pos = cam.positionCartographic;
    if (!pos || !Number.isFinite(pos.longitude) || !Number.isFinite(pos.latitude)) return;

    scratchCarto.longitude = pos.longitude;
    scratchCarto.latitude = pos.latitude;
    scratchCarto.height = pos.height;

    let heading = cam.heading;
    let pitch = cam.pitch;
    let changed = false;

    const maxP = L.maxPitchDeg * DEG;
    const minP = L.minPitchDeg * DEG;
    if (pitch > maxP) { pitch = maxP; changed = true; }
    if (pitch < minP) { pitch = minP; changed = true; }

    if (clampToBounds(scratchCarto, L.bounds)) changed = true;
    const ground = this._groundHeightRad(scratchCarto.longitude, scratchCarto.latitude);
    const minH = (Number.isFinite(ground) ? ground : 0) + L.minClearanceM;
    if (scratchCarto.height < minH) { scratchCarto.height = minH; changed = true; }
    if (scratchCarto.height > L.maxRange) { scratchCarto.height = L.maxRange; changed = true; }

    // Only apply if genuine drift outside limits occurred and user is idle
    if (changed && this._activePointers === 0 && !this._anim) {
      cam.setView({
        destination: Cartesian3.fromRadians(scratchCarto.longitude, scratchCarto.latitude, scratchCarto.height),
        orientation: { heading, pitch, roll: 0 },
      });
    }
  }

  // ───────────────────────── frame loop ─────────────────────────
  _onPreRender() {
    if (this._disposed) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._lastNow) / 1000);
    this._lastNow = now;

    if (this._anim) {
      this._stepAnim(now);
    } else if (this._rotating && now >= this._pausedUntil && this._activePointers === 0 && !this._flightActive) {
      this._stepRotate(dt);
    }

    this._enforceLimits();

    if (now - this._lastEmit > 100) {
      this._lastEmit = now;
      const h = this.camera.heading;
      if (!(Math.abs(shortestAngleDelta(h, this._lastHeadingEmit)) < 0.001)) {
        this._lastHeadingEmit = h;
        this._emit('view', {
          headingDeg: ((h / DEG) % 360 + 360) % 360,
          pitchDeg: this.camera.pitch / DEG,
          heightM: this.camera.positionCartographic?.height || 0,
        });
      }
    }
  }

  _userActive() {
    this._anim = null;
    this._pausedUntil = performance.now() + 1500;
    this._rotateTarget = null;
  }

  _userEnded() {
    this._pausedUntil = performance.now() + 1500;
    this._rotateTarget = null;
  }

  // ───────────────────────── view state ─────────────────────────
  /** Infallible ground point under screen centre */
  _pickCenter() {
    const c = this.canvas;
    scratchCenterPixel.x = c.clientWidth / 2;
    scratchCenterPixel.y = c.clientHeight / 2;
    const ray = this.camera.getPickRay(scratchCenterPixel);
    let p = null;

    if (ray) {
      // 1. Ray-ellipsoid test at local elevation
      const camC = this.camera.positionCartographic;
      const h = camC ? (this._groundHeightRad(camC.longitude, camC.latitude) || 0) : 0;
      const R = Ellipsoid.WGS84.radii;
      const iv = IntersectionTests.rayEllipsoid(ray, new Ellipsoid(R.x + h, R.y + h, R.z + h));
      if (iv) {
        p = Ray.getPoint(ray, iv.start, new Cartesian3());
      }
    }

    // 2. Standard globe pickEllipsoid fallback
    if (!p) {
      p = this.camera.pickEllipsoid(scratchCenterPixel, this.scene.globe.ellipsoid);
    }

    // 3. Fallback to camera position ground projection
    if (!p) {
      const camC = this.camera.positionCartographic;
      if (camC) {
        p = Cartesian3.fromRadians(camC.longitude, camC.latitude, 0);
      }
    }

    // 4. Default anchor
    if (!p) {
      p = this._lastTarget || Cartesian3.fromDegrees(this.opts.focusView.lon, this.opts.focusView.lat, 0);
    }

    this._lastTarget = Cartesian3.clone(p);
    return p;
  }

  readView() {
    const target = this._pickCenter();
    const range = Math.max(1, Cartesian3.distance(this.camera.positionWC, target));
    return { target, heading: this.camera.heading, pitch: this.camera.pitch, range };
  }

  applyView(target, heading, pitch, range) {
    if (!target || !Number.isFinite(range)) return;
    this.camera.lookAt(target, new HeadingPitchRange(heading, pitch, range));
    this.camera.lookAtTransform(Matrix4.IDENTITY);
    if (this.scene) this.scene.requestRender();
  }

  describe() {
    const v = this.readView();
    const c = Cartographic.fromCartesian(v.target);
    const cp = this.camera.positionCartographic;
    return {
      target: c ? { lon: c.longitude / DEG, lat: c.latitude / DEG, height: c.height } : { lon: 79.8083, lat: 11.9416, height: 0 },
      headingDeg: ((v.heading / DEG) % 360 + 360) % 360,
      pitchDeg: v.pitch / DEG,
      rangeM: v.range,
      camera: cp ? { lon: cp.longitude / DEG, lat: cp.latitude / DEG, height: cp.height } : { lon: 79.8083, lat: 11.9416, height: 2000 },
      rotating: this._rotating,
      animating: !!this._anim || this._flightActive,
    };
  }

  // ───────────────────────── animation ─────────────────────────
  cancelAnimation() {
    this._anim = null;
  }

  cancelFlight() {
    try { this.camera.cancelFlight(); } catch { /* none */ }
    this._flightActive = false;
  }

  _animateTo(to, seconds = this.opts.buttonAnimSec, ease = easeOutQuart) {
    this.cancelFlight();
    const from = this.readView();
    this._anim = { from, to, t0: performance.now(), dur: Math.max(1, seconds * 1000), ease };
    this._rotateTarget = null;
    if (this.scene) this.scene.requestRender();
  }

  _stepAnim(now) {
    const a = this._anim;
    if (!a) return;
    const u = clamp((now - a.t0) / a.dur, 0, 1);
    const e = a.ease(u);
    const target = lerpTarget(a.from.target, a.to.target, e);
    const heading = a.from.heading + shortestAngleDelta(a.from.heading, a.to.heading) * e;
    const pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * e;
    const range = a.from.range * Math.pow(a.to.range / a.from.range, e);
    this.applyView(target, heading, pitch, range);
    if (u >= 1) {
      this._anim = null;
      this._emit('animation:end', {});
    } else if (this.scene) {
      this.scene.requestRender();
    }
  }

  _base() {
    return this._anim ? { ...this._anim.to } : this.readView();
  }

  _clampRange(r) {
    const L = this.opts.limits;
    return clamp(r, L.minRange, this._limitsSuspended ? Number.POSITIVE_INFINITY : L.maxRange * 0.98);
  }

  // ───────────────────────── public actions ─────────────────────────
  zoomIn(factor = this.opts.zoomStepFactor) {
    const b = this._base();
    this._animateTo({ ...b, range: this._clampRange(b.range * factor) });
  }

  zoomOut(factor = this.opts.zoomStepFactor) {
    const b = this._base();
    this._animateTo({ ...b, range: this._clampRange(b.range / factor) });
  }

  tiltUp(deg = this.opts.tiltStepDeg) {
    const b = this._base();
    const L = this.opts.limits;
    this._animateTo({ ...b, pitch: clamp(b.pitch - deg * DEG, L.minPitchDeg * DEG, L.maxPitchDeg * DEG) });
  }

  tiltDown(deg = this.opts.tiltStepDeg) {
    const b = this._base();
    const L = this.opts.limits;
    this._animateTo({ ...b, pitch: clamp(b.pitch + deg * DEG, L.minPitchDeg * DEG, L.maxPitchDeg * DEG) });
  }

  /** Rotate Clockwise around the current target */
  rotateClockwise(deg = this.opts.rotateStepDeg) {
    const b = this._base();
    this._animateTo({ ...b, heading: b.heading + deg * DEG });
  }

  /** Rotate Anticlockwise around the current target */
  rotateAnticlockwise(deg = this.opts.rotateStepDeg) {
    const b = this._base();
    this._animateTo({ ...b, heading: b.heading - deg * DEG });
  }

  panBy(rightSteps, forwardSteps) {
    const b = this._base();
    const step = panStepMeters(b.range, this.opts.panStepFraction);
    const t = offsetTarget(b.target, b.heading, forwardSteps * step, rightSteps * step, (lon, lat) => this._groundHeightRad(lon, lat));
    this._animateTo({ ...b, target: t });
  }

  panLeft() { this.panBy(-1, 0); }
  panRight() { this.panBy(1, 0); }
  panForward() { this.panBy(0, 1); }
  panBack() { this.panBy(0, -1); }
  panUp() { this.panForward(); }
  panDown() { this.panBack(); }
  panNorthWest() { this.panBy(-0.7071, 0.7071); }
  panNorthEast() { this.panBy(0.7071, 0.7071); }
  panSouthWest() { this.panBy(-0.7071, -0.7071); }
  panSouthEast() { this.panBy(0.7071, -0.7071); }

  toggleRotate(force, direction = 1) {
    this._rotating = typeof force === 'boolean' ? force : !this._rotating;
    this._rotateDirection = direction >= 0 ? 1 : -1;
    this._rotateTarget = null;
    this._pausedUntil = 0;
    if (this._rotating) { this._anim = null; this.cancelFlight(); }
    this._emit('rotate', { rotating: this._rotating });
    return this._rotating;
  }

  get rotating() { return this._rotating; }

  _stepRotate(dt) {
    if (!this._rotateTarget) this._rotateTarget = this._pickCenter();
    const cam = this.camera;
    const range = Math.max(1, Cartesian3.distance(cam.positionWC, this._rotateTarget));
    const heading = cam.heading + (this._rotateDirection * this.opts.rotateDegPerSec * DEG * dt);
    this.applyView(this._rotateTarget, heading, cam.pitch, range);
  }

  flyToView(view, { duration = this.opts.flightSec, onComplete, onCancel } = {}) {
    this._anim = null;
    this._rotating = false;
    this._emit('rotate', { rotating: false });
    let h = view.height;
    if (!Number.isFinite(h)) h = this._groundHeightRad(view.lon * DEG, view.lat * DEG);
    if (!Number.isFinite(h)) h = 0;
    const center = Cartesian3.fromDegrees(view.lon, view.lat, h);
    this._flightActive = true;
    this.camera.flyToBoundingSphere(new BoundingSphere(center, 1), {
      offset: new HeadingPitchRange((view.headingDeg ?? 0) * DEG, (view.pitchDeg ?? -45) * DEG, view.range ?? 4000),
      duration,
      easingFunction: EasingFunction.QUADRATIC_IN_OUT,
      complete: () => { this._flightActive = false; this._emit('flight:end', { view }); onComplete?.(); },
      cancel: () => { this._flightActive = false; onCancel?.(); },
    });
  }

  resetView(opts) {
    this.flyToView(this.opts.initialView, opts);
  }

  focusPuducherry(opts) {
    this.flyToView(this.opts.focusView, opts);
  }

  /** Reset Heading to North (0 deg) */
  resetNorth() {
    const b = this._base();
    this._animateTo({ ...b, heading: 0 }, 0.6, easeInOutCubic);
  }

  /** Reset Pitch to top-down 2D view (-89 deg) and Heading to North */
  resetTopDown() {
    const b = this._base();
    this._animateTo({ ...b, pitch: -89 * DEG, heading: 0 }, 0.7, easeInOutCubic);
  }

  _onKeyDown(e) {
    if (this._disposed || e.defaultPrevented) return;
    if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let handled = true;
    switch (k) {
      case '+':
      case '=':
        this.zoomIn();
        break;
      case '-':
      case '_':
        this.zoomOut();
        break;
      case 'r':
      case 'R':
        this.resetView();
        break;
      case 'f':
      case 'F':
        this.focusPuducherry();
        break;
      case 'n':
      case 'N':
        this.resetNorth();
        break;
      case 't':
      case 'T':
        this.resetTopDown();
        break;
      case 'ArrowLeft':
        if (e.shiftKey) this.rotateAnticlockwise(); else this.panLeft();
        break;
      case 'ArrowRight':
        if (e.shiftKey) this.rotateClockwise(); else this.panRight();
        break;
      case 'ArrowUp':
        if (e.shiftKey) this.tiltUp(); else this.panForward();
        break;
      case 'ArrowDown':
        if (e.shiftKey) this.tiltDown(); else this.panBack();
        break;
      case 'PageUp':
        this.tiltUp();
        break;
      case 'PageDown':
        this.tiltDown();
        break;
      case 'Escape':
        if (this._rotating) this.toggleRotate(false); else handled = false;
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  }
}

/**
 * Touch Gestures: Pinch = zoom, Twist = rotate, 2-finger drag = pan.
 */
export class TouchGestures {
  constructor(nav) {
    this.nav = nav;
    this.pointers = new Map();
    this.prev = null;
    this.active = false;
    const canvas = nav.canvas;
    this._down = (e) => this._onDown(e);
    this._move = (e) => this._onMove(e);
    this._up = (e) => this._onUp(e);
    canvas.addEventListener('pointerdown', this._down, true);
    window.addEventListener('pointermove', this._move, true);
    window.addEventListener('pointerup', this._up, true);
    window.addEventListener('pointercancel', this._up, true);
  }

  dispose() {
    const canvas = this.nav.canvas;
    canvas.removeEventListener('pointerdown', this._down, true);
    window.removeEventListener('pointermove', this._move, true);
    window.removeEventListener('pointerup', this._up, true);
    window.removeEventListener('pointercancel', this._up, true);
  }

  _metrics() {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      dist: Math.hypot(b.x - a.x, b.y - a.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  }

  _onDown(e) {
    if (e.pointerType !== 'touch') return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      this.prev = this._metrics();
      this.active = true;
      this.nav.scene.screenSpaceCameraController.enableInputs = false;
      this.nav._userActive();
    }
  }

  _onMove(e) {
    if (e.pointerType !== 'touch' || !this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!this.active) return;
    const cur = this._metrics();
    if (!cur || !this.prev) return;
    const nav = this.nav;
    const v = nav.readView();
    const dx = cur.cx - this.prev.cx;
    const dy = cur.cy - this.prev.cy;
    const mpp = metersPerPixel(nav.camera.frustum.fovy ?? 1, v.range, nav.canvas.clientHeight);
    const sinP = Math.max(0.3, Math.sin(Math.abs(v.pitch)));
    let range = v.range;
    if (this.prev.dist > 4 && cur.dist > 4) range = nav._clampRange(range * (this.prev.dist / cur.dist));
    const heading = v.heading - shortestAngleDelta(this.prev.angle, cur.angle);
    const target = offsetTarget(v.target, v.heading, (dy * mpp) / sinP, -dx * mpp, (lon, lat) => nav._groundHeightRad(lon, lat));
    nav.applyView(target, heading, v.pitch, range);
    this.prev = cur;
  }

  _onUp(e) {
    if (e.pointerType !== 'touch') return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2 && this.active) {
      this.active = false;
      this.prev = null;
      this.nav.scene.screenSpaceCameraController.enableInputs = true;
      this.nav._userEnded();
    }
  }
}
