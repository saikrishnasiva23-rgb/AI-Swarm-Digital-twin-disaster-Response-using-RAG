/**
 * DisasterCameraController — Smooth Cinematic Camera Transitions & Localized Ground Motion Shake.
 * Manages dedicated viewpoints and animations for all disaster scenarios:
 * - Flood: Low-oblique sea-level coastal view along Goubert Ave, smoothly following advancing water inland.
 * - Earthquake: Smoothly flies to selected affected area before initiating localized seismic shake with realistic envelope (buildup, peak, decay).
 * - Tsunami: Cinematic offshore vantage showing incoming ocean wave approaching the coastline.
 * - Cyclone: High-altitude panoramic view of Bay of Bengal spiral.
 * - Smooth restoration to default command-center view on Stop or completion.
 */
import * as Cesium from 'cesium';

export class DisasterCameraController {
  /**
   * @param {Cesium.Viewer} viewer
   */
  constructor(viewer) {
    this.viewer = viewer;
    this.camera = viewer ? viewer.camera : null;
    this.scene = viewer ? viewer.scene : null;

    // Ground motion camera shake state
    this.isShaking = false;
    this.shakeIntensity = 1.0;
    this.shakeDuration = 10; // seconds
    this._shakeAnimId = null;
    this._shakeStartTime = 0;
    this._shakeTargetLon = 79.812;
    this._shakeTargetLat = 11.918;
    this._shakeBaseHeading = 0;
    this._shakeBasePitch = 0;
    this._onShakeComplete = null;

    // Default initial viewpoint (Puducherry center)
    this.defaultView = {
      destination: Cesium.Cartesian3.fromDegrees(79.825, 11.935, 3800),
      orientation: {
        heading: Cesium.Math.toRadians(0),
        pitch: Cesium.Math.toRadians(-55),
        roll: 0.0,
      },
    };
  }

  /**
   * Cinematic Sea-Level Coastal View for Flood Simulation
   * Starts near sea level on Goubert Ave looking west-northwest into city.
   */
  flyToFloodCinematic(onComplete = null) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') return;
    this.stopShake(false);

    this.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(79.8395, 11.9320, 68), // ~68m altitude near sea level
      orientation: {
        heading: Cesium.Math.toRadians(285), // Looking inland towards White Town & Canal
        pitch: Cesium.Math.toRadians(-16),  // Low-oblique angle
        roll: 0.0,
      },
      duration: 2.5,
      complete: onComplete,
    });
  }

  /**
   * Smoothly follow advancing floodwater inland as progression increases
   */
  trackFloodAdvancement(progression = 0.5) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') return;
    const clamped = Math.max(0, Math.min(1, progression));

    // Move smoothly from coastal Goubert Ave inland to Mudaliarpet lowlands
    const lon = 79.838 - clamped * 0.030;
    const lat = 11.930 - clamped * 0.012;
    const height = 75 + clamped * 280;

    this.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
      orientation: {
        heading: Cesium.Math.toRadians(280 + clamped * 15),
        pitch: Cesium.Math.toRadians(-18 - clamped * 12),
        roll: 0.0,
      },
      duration: 1.8,
    });
  }

  /**
   * Smoothly move camera toward the selected affected region before earthquake shaking starts
   */
  flyToEarthquakeCinematic(targetLon = 79.812, targetLat = 11.918, onComplete = null) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') {
      if (onComplete) onComplete();
      return;
    }
    this.stopShake(false);

    this._shakeTargetLon = targetLon;
    this._shakeTargetLat = targetLat;

    this.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(targetLon, targetLat - 0.014, 2100),
      orientation: {
        heading: Cesium.Math.toRadians(0),
        pitch: Cesium.Math.toRadians(-45),
        roll: 0.0,
      },
      duration: 2.2,
      complete: onComplete,
    });
  }

  /**
   * Localized Seismic Shake centered on the affected region with realistic buildup-peak-decay envelope
   * @param {number} targetLon Center longitude
   * @param {number} targetLat Center latitude
   * @param {number} intensity Shake intensity (0.5 to 2.5)
   * @param {number} durationSec Duration in seconds (0 for continuous)
   * @param {Function} [onComplete] Callback when shaking completes
   */
  startLocalizedShake(targetLon = 79.812, targetLat = 11.918, intensity = 1.0, durationSec = 10, onComplete = null) {
    if (this.isShaking || !this.camera) return;
    if (typeof window === 'undefined') return;

    this.isShaking = true;
    this.shakeIntensity = Math.max(0.3, Math.min(2.5, intensity));
    this.shakeDuration = durationSec;
    this._shakeTargetLon = targetLon;
    this._shakeTargetLat = targetLat;
    this._shakeBaseHeading = this.camera.heading || 0;
    this._shakeBasePitch = this.camera.pitch || -0.785;
    this._shakeStartTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._onShakeComplete = onComplete;

    const updateShake = () => {
      if (!this.isShaking || !this.camera) return;

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = (now - this._shakeStartTime) / 1000;

      // Check duration expiration
      if (this.shakeDuration > 0 && elapsed >= this.shakeDuration) {
        this.stopShake(true);
        if (this._onShakeComplete) {
          const cb = this._onShakeComplete;
          this._onShakeComplete = null;
          cb();
        }
        return;
      }

      // Calculate seismic envelope E(t):
      // - Phase 1 (0 to 2s): Linear buildup from 0.15 to 1.0 (P-wave micro-tremors)
      // - Phase 2 (2s to 6s): S-wave peak with irregular lateral acceleration
      // - Phase 3 (6s+): Exponential coda decay
      let envelope = 1.0;
      if (elapsed < 2.0) {
        envelope = 0.15 + (elapsed / 2.0) * 0.85;
      } else if (elapsed > 6.0 && this.shakeDuration > 0) {
        const decayTime = elapsed - 6.0;
        envelope = Math.max(0.08, Math.exp(-decayTime / 2.2));
      }

      // Realistic primary & secondary wave frequencies (3.5Hz & 6.8Hz) with irregular jitter
      const pJitter = (Math.sin(elapsed * 22.0) + Math.cos(elapsed * 44.0) * 0.35) * 0.0014 * this.shakeIntensity * envelope;
      const sJitter = (Math.cos(elapsed * 14.0) + Math.sin(elapsed * 28.0) * 0.4) * 0.0018 * this.shakeIntensity * envelope;

      // Keep camera centered by oscillating pitch/heading gently around the baseline
      if (typeof this.camera.setView === 'function') {
        try {
          this.camera.setView({
            orientation: {
              heading: this._shakeBaseHeading + sJitter,
              pitch: this._shakeBasePitch + pJitter,
              roll: sJitter * 0.4,
            },
          });
        } catch (e) {
          // Ignore orientation lock errors during user drag
        }
      }

      if (this.scene && typeof this.scene.requestRender === 'function') {
        this.scene.requestRender();
      }

      if (typeof requestAnimationFrame !== 'undefined') {
        this._shakeAnimId = requestAnimationFrame(updateShake);
      } else {
        this._shakeAnimId = setTimeout(updateShake, 30);
      }
    };

    updateShake();
  }

  /**
   * Stops ground motion camera shake immediately and optionally restores initial view
   */
  stopShake(restoreCamera = false) {
    this.isShaking = false;
    if (this._shakeAnimId) {
      if (typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(this._shakeAnimId);
      } else {
        clearTimeout(this._shakeAnimId);
      }
      this._shakeAnimId = null;
    }

    if (restoreCamera) {
      this.restoreInitialView();
    } else if (this.scene && typeof this.scene.requestRender === 'function') {
      this.scene.requestRender();
    }
  }

  /**
   * Offshore Vantage for Tsunami (Approaching Bay of Bengal Wave)
   */
  flyToTsunamiCinematic(onComplete = null) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') return;
    this.stopShake(false);

    this.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(79.94, 11.93, 2600),
      orientation: {
        heading: Cesium.Math.toRadians(270), // Facing due west towards Puducherry shoreline
        pitch: Cesium.Math.toRadians(-24),
        roll: 0.0,
      },
      duration: 2.8,
      complete: onComplete,
    });
  }

  /**
   * Low Coastal View for Tsunami Shoreline Impact
   */
  flyToTsunamiImpact(onComplete = null) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') return;

    this.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(79.842, 11.928, 85),
      orientation: {
        heading: Cesium.Math.toRadians(280),
        pitch: Cesium.Math.toRadians(-18),
        roll: 0.0,
      },
      duration: 2.0,
      complete: onComplete,
    });
  }

  /**
   * Wide Orbit View for Cyclone (Bay of Bengal + Puducherry coastline)
   */
  flyToCycloneCinematic(onComplete = null) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') return;
    this.stopShake(false);

    this.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(80.05, 11.85, 38000),
      orientation: {
        heading: Cesium.Math.toRadians(315),
        pitch: Cesium.Math.toRadians(-48),
        roll: 0.0,
      },
      duration: 3.0,
      complete: onComplete,
    });
  }

  /**
   * Restores normal overhead Digital Twin view smoothly
   */
  restoreInitialView(onComplete = null) {
    if (!this.camera || typeof this.camera.flyTo !== 'function') return;
    this.stopShake(false);

    this.camera.flyTo({
      destination: this.defaultView.destination,
      orientation: this.defaultView.orientation,
      duration: 2.0,
      complete: onComplete,
    });
  }

  destroy() {
    this.stopShake(false);
  }
}
