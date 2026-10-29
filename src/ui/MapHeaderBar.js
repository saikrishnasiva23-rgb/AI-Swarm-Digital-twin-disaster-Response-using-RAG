/**
 * MapHeaderBar — Top floating navigation bar for Pondicherry Digital Twin.
 * Houses:
 * 1. Geographical Search with autocomplete (neighbourhoods, landmarks, facilities)
 * 2. 6 Map Display Mode selectors (Street, Satellite, Hybrid, Terrain, Disaster, 3D)
 * 3. Quick Map actions (Fullscreen, Reset View, Reset North, 3D Tilt)
 */
import { MAP_MODES } from '../render/MapModeManager.js';
import { PUDUCHERRY_PRESETS } from './UserLocation.js';

const STYLE_ID = 'dt-map-header-style';
const CSS = `
.dt-mheader {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 35;
  display: flex;
  align-items: center;
  gap: 10px;
  background: rgba(8, 18, 36, 0.88);
  border: 1px solid rgba(34, 211, 238, 0.35);
  border-radius: 12px;
  padding: 6px 12px;
  backdrop-filter: blur(12px);
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.55);
  color: #e2f2ff;
  font: 12px/1.3 'IBM Plex Sans', -apple-system, sans-serif;
  user-select: none;
}
.dt-mheader__search-wrap {
  position: relative;
  width: 250px;
}
.dt-mheader__search-input {
  width: 100%;
  padding: 6px 10px 6px 30px;
  background: rgba(15, 30, 58, 0.85);
  border: 1px solid rgba(34, 211, 238, 0.3);
  border-radius: 8px;
  color: #ffffff;
  font-size: 11.5px;
  outline: none;
  transition: all 0.2s;
  box-sizing: border-box;
}
.dt-mheader__search-input:focus {
  border-color: #22d3ee;
  background: rgba(18, 38, 74, 0.95);
  box-shadow: 0 0 12px rgba(34, 211, 238, 0.3);
}
.dt-mheader__search-ico {
  position: absolute;
  left: 9px;
  top: 50%;
  transform: translateY(-50%);
  color: #94a3b8;
  font-size: 13px;
  pointer-events: none;
}
.dt-mheader__dropdown {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  max-height: 280px;
  overflow-y: auto;
  background: rgba(8, 20, 40, 0.96);
  border: 1px solid rgba(34, 211, 238, 0.4);
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
  display: none;
  flex-direction: column;
  z-index: 50;
}
.dt-mheader__dropdown--open {
  display: flex;
}
.dt-mheader__drop-item {
  padding: 8px 12px;
  cursor: pointer;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  transition: background 0.15s;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dt-mheader__drop-item:hover {
  background: rgba(34, 211, 238, 0.18);
}
.dt-mheader__drop-title {
  font-weight: 600;
  font-size: 12px;
  color: #fff;
}
.dt-mheader__drop-meta {
  font-size: 10px;
  color: #94a3b8;
}
.dt-mheader__modes {
  display: flex;
  gap: 4px;
  padding: 2px;
  background: rgba(12, 24, 48, 0.7);
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.dt-mheader__mode-btn {
  padding: 5px 9px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  transition: all 0.15s;
  white-space: nowrap;
}
.dt-mheader__mode-btn:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}
.dt-mheader__mode-btn--active {
  background: rgba(34, 211, 238, 0.22);
  border-color: rgba(34, 211, 238, 0.45);
  color: #38bdf8;
  box-shadow: 0 0 10px rgba(34, 211, 238, 0.25);
}
.dt-mheader__actions {
  display: flex;
  gap: 4px;
}
.dt-mheader__action-btn {
  padding: 5px 8px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 6px;
  color: #cbd5e1;
  font-size: 11px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  transition: all 0.15s;
}
.dt-mheader__action-btn:hover {
  background: rgba(34, 211, 238, 0.2);
  border-color: #22d3ee;
  color: #fff;
}
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class MapHeaderBar {
  /**
   * @param {object} options
   * @param {import('../render/MapModeManager.js').MapModeManager} options.mapModeManager
   * @param {import('./UserLocation.js').UserLocationManager} options.userLocationManager
   * @param {Array} options.facilities
   * @param {object} options.nav
   * @param {Function} [options.onSelectLocation=null]
   * @param {HTMLElement} [options.parent=document.body]
   */
  constructor({ mapModeManager, userLocationManager, facilities = [], nav = null, onSelectLocation = null, parent = document.body }) {
    ensureStyle();
    this.mapModeManager = mapModeManager;
    this.userLocationManager = userLocationManager;
    this.facilities = facilities;
    this.nav = nav;
    this.onSelectLocation = onSelectLocation;
    this.parent = parent;

    this.root = document.createElement('header');
    this.root.className = 'dt-mheader';
    this.root.setAttribute('aria-label', 'Map Controls & Search');

    this._render();
    this.parent.appendChild(this.root);
  }

  _render() {
    this.root.innerHTML = `
      <div class="dt-mheader__search-wrap">
        <span class="dt-mheader__search-ico">🔍</span>
        <input type="text" id="dtSearchInput" class="dt-mheader__search-input" placeholder="Search Puducherry locality, hospital, shelter…" autocomplete="off">
        <div id="dtSearchDrop" class="dt-mheader__dropdown"></div>
      </div>

      <div class="dt-mheader__modes">
        <button class="dt-mheader__mode-btn" data-mode="${MAP_MODES.STREET}" title="Detailed street map with building footprints and road names">
          🗺️ Street
        </button>
        <button class="dt-mheader__mode-btn" data-mode="${MAP_MODES.SATELLITE}" title="High-resolution satellite view">
          🛰️ Satellite
        </button>
        <button class="dt-mheader__mode-btn dt-mheader__mode-btn--active" data-mode="${MAP_MODES.HYBRID}" title="Satellite imagery with street network and place names">
          🌐 Hybrid
        </button>
        <button class="dt-mheader__mode-btn" data-mode="${MAP_MODES.TERRAIN}" title="Topographical shaded relief view">
          ⛰️ Terrain
        </button>
        <button class="dt-mheader__mode-btn" data-mode="${MAP_MODES.DISASTER}" title="Tactical high-contrast canvas for disaster operations">
          🚨 Disaster
        </button>
        <button class="dt-mheader__mode-btn" data-mode="${MAP_MODES.VIEW_3D}" title="Perspective 3D building view">
          🏢 3D
        </button>
      </div>

      <div class="dt-mheader__actions">
        <button id="dtBtnResetNorth" class="dt-mheader__action-btn" title="Reset map orientation to North (key N)">
          🧭 North
        </button>
        <button id="dtBtnTopDown" class="dt-mheader__action-btn" title="Reset to top-down 2D view (key T)">
          ⬇ 2D
        </button>
        <button id="dtBtnResetView" class="dt-mheader__action-btn" title="Reset camera to Pondicherry overview (key R)">
          ⌖ Reset
        </button>
        <button id="dtBtnFullscreen" class="dt-mheader__action-btn" title="Toggle Fullscreen mode">
          ⛶ Fullscreen
        </button>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    // Mode switcher
    const modeBtns = this.root.querySelectorAll('.dt-mheader__mode-btn');
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        modeBtns.forEach((b) => b.classList.remove('dt-mheader__mode-btn--active'));
        btn.classList.add('dt-mheader__mode-btn--active');
        if (this.mapModeManager) {
          this.mapModeManager.setMode(btn.dataset.mode);
        }
      });
    });

    // Reset North
    const btnNorth = this.root.querySelector('#dtBtnResetNorth');
    btnNorth.addEventListener('click', () => {
      if (this.nav && this.nav.resetNorth) {
        this.nav.resetNorth();
      }
    });

    // Reset Top-Down (2D)
    const btnTopDown = this.root.querySelector('#dtBtnTopDown');
    if (btnTopDown) {
      btnTopDown.addEventListener('click', () => {
        if (this.nav && this.nav.resetTopDown) {
          this.nav.resetTopDown();
        }
      });
    }

    // Reset View
    const btnReset = this.root.querySelector('#dtBtnResetView');
    btnReset.addEventListener('click', () => {
      if (this.nav && this.nav.resetView) {
        this.nav.resetView();
      }
    });

    // Fullscreen Toggle
    const btnFs = this.root.querySelector('#dtBtnFullscreen');
    btnFs.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch((err) => console.warn(err));
        btnFs.innerHTML = '🗗 Exit';
      } else {
        document.exitFullscreen().catch((err) => console.warn(err));
        btnFs.innerHTML = '⛶ Fullscreen';
      }
    });

    // Search input & autocomplete
    const searchInput = this.root.querySelector('#dtSearchInput');
    const searchDrop = this.root.querySelector('#dtSearchDrop');

    searchInput.addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      if (q.length < 2) {
        searchDrop.classList.remove('dt-mheader__dropdown--open');
        return;
      }

      // Filter presets
      const matchedPresets = PUDUCHERRY_PRESETS
        .filter((p) => p.name.toLowerCase().includes(q) || (p.desc && p.desc.toLowerCase().includes(q)))
        .map((p) => ({
          title: p.name,
          category: 'Puducherry Locality',
          lon: p.lon,
          lat: p.lat,
          desc: p.desc,
        }));

      // Filter facilities
      const matchedFacilities = this.facilities
        .filter((f) => f.name.toLowerCase().includes(q) || (f.address && f.address.toLowerCase().includes(q)) || (f.type && f.type.toLowerCase().includes(q)))
        .slice(0, 8)
        .map((f) => ({
          title: f.name,
          category: `${f.category.toUpperCase()} (${f.type || 'Facility'})`,
          lon: f.longitude,
          lat: f.latitude,
          desc: f.address || 'Puducherry',
          id: f.id,
        }));

      const results = [...matchedPresets, ...matchedFacilities];
      if (results.length === 0) {
        searchDrop.innerHTML = '<div style="padding:10px;color:#94a3b8;font-size:11px;text-align:center;">No matching locations found.</div>';
        searchDrop.classList.add('dt-mheader__dropdown--open');
        return;
      }

      searchDrop.innerHTML = results.map((r, i) => `
        <div class="dt-mheader__drop-item" data-idx="${i}">
          <div class="dt-mheader__drop-title">${r.title}</div>
          <div class="dt-mheader__drop-meta">${r.category} · ${r.desc}</div>
        </div>
      `).join('');

      searchDrop.querySelectorAll('.dt-mheader__drop-item').forEach((itemEl, idx) => {
        itemEl.addEventListener('click', () => {
          const item = results[idx];
          searchInput.value = item.title;
          searchDrop.classList.remove('dt-mheader__dropdown--open');

          // Fly to location
          if (this.userLocationManager) {
            this.userLocationManager.setLocation(item.lon, item.lat, item.title, 'SEARCH');
            this.userLocationManager.flyTo(this.nav);
          }

          if (this.onSelectLocation) {
            this.onSelectLocation(item);
          }
        });
      });

      searchDrop.classList.add('dt-mheader__dropdown--open');
    });

    // Close dropdown on click outside
    document.addEventListener('click', (e) => {
      if (!this.root.contains(e.target)) {
        searchDrop.classList.remove('dt-mheader__dropdown--open');
      }
    });
  }

  destroy() {
    this.root.remove();
  }
}
