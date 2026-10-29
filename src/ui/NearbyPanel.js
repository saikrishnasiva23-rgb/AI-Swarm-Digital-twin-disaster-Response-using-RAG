/**
 * Nearby Emergency Resources Panel.
 * Dynamically computes real distances from the user's selected location to all facilities,
 * ranks them by proximity, and allows one-click focus/highlighting on the 3D map.
 */
import { haversineDistanceM, formatDistance, compassBearing, compassDirection } from '../geo/distance.js';
import { getFacilityCategory, getFacilityColor } from '../config/facilityCategories.js';
import { PUDUCHERRY_PRESETS } from './UserLocation.js';

const STYLE_ID = 'dt-nearby-panel-style';
const CSS = `
.dt-npanel {
  position: fixed;
  right: 14px;
  top: 14px;
  width: 360px;
  max-height: calc(100vh - 28px);
  z-index: 30;
  display: flex;
  flex-direction: column;
  background: rgba(8, 18, 36, 0.92);
  border: 1px solid rgba(34, 211, 238, 0.35);
  border-radius: 12px;
  backdrop-filter: blur(10px);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55);
  color: #e2f2ff;
  font: 12px/1.4 'IBM Plex Sans', -apple-system, sans-serif;
  user-select: none;
  overflow: hidden;
  transition: transform 0.25s ease;
}
.dt-npanel--minimized {
  height: 44px;
  max-height: 44px;
}
.dt-npanel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: rgba(15, 33, 64, 0.7);
  border-bottom: 1px solid rgba(34, 211, 238, 0.2);
}
.dt-npanel__title {
  font: 700 12px/1 'Rajdhani', sans-serif;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #22d3ee;
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-npanel__toggle {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 16px;
  cursor: pointer;
  padding: 2px 6px;
}
.dt-npanel__toggle:hover { color: #fff; }
.dt-npanel__body {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
}
.dt-npanel__loc-box {
  padding: 10px 12px;
  background: rgba(11, 24, 48, 0.6);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.dt-npanel__loc-title {
  font-size: 11px;
  color: #93c5fd;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  margin-bottom: 5px;
  display: flex;
  justify-content: space-between;
}
.dt-npanel__select {
  width: 100%;
  padding: 6px 8px;
  background: #0f1f38;
  border: 1px solid rgba(34, 211, 238, 0.3);
  border-radius: 6px;
  color: #e2f2ff;
  font-size: 11.5px;
  outline: none;
  margin-bottom: 6px;
}
.dt-npanel__gps-btn {
  width: 100%;
  padding: 6px 10px;
  background: rgba(34, 211, 238, 0.15);
  border: 1px solid rgba(34, 211, 238, 0.4);
  border-radius: 6px;
  color: #38bdf8;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all 0.2s;
}
.dt-npanel__gps-btn:hover {
  background: rgba(34, 211, 238, 0.3);
  color: #ffffff;
}
.dt-npanel__tabs {
  display: flex;
  gap: 4px;
  padding: 8px 10px;
  overflow-x: auto;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(6, 15, 30, 0.5);
}
.dt-npanel__tab {
  padding: 4px 8px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.dt-npanel__tab:hover { color: #e2f2ff; background: rgba(255, 255, 255, 0.05); }
.dt-npanel__tab--active {
  background: rgba(34, 211, 238, 0.18);
  border-color: rgba(34, 211, 238, 0.4);
  color: #38bdf8;
  font-weight: 600;
}
.dt-npanel__list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dt-npanel__item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  background: rgba(14, 28, 54, 0.6);
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  transition: all 0.15s;
  cursor: pointer;
}
.dt-npanel__item:hover {
  background: rgba(20, 42, 80, 0.85);
  border-color: rgba(34, 211, 238, 0.4);
  transform: translateY(-1px);
}
.dt-npanel__item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dt-npanel__badge {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 4px;
  color: #fff;
  letter-spacing: 0.05em;
}
.dt-npanel__dist {
  font-weight: 700;
  font-size: 11.5px;
  color: #facc15;
  font-family: 'IBM Plex Mono', monospace;
}
.dt-npanel__name {
  font-weight: 600;
  font-size: 12.5px;
  color: #ffffff;
  line-height: 1.25;
}
.dt-npanel__desc {
  font-size: 11px;
  color: #94a3b8;
}
.dt-npanel__foot {
  padding: 8px 12px;
  background: rgba(8, 18, 36, 0.95);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 10px;
  color: #718096;
  line-height: 1.35;
}
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class NearbyResourcesPanel {
  /**
   * @param {object} options
   * @param {Array} options.facilities all loaded facilities
   * @param {import('./UserLocation.js').UserLocationManager} options.userLocationManager
   * @param {object} options.facilityLayerApi facility layer instance
   * @param {object} options.nav navigation controller
   * @param {HTMLElement} [options.parent=document.body]
   */
  constructor({ facilities, userLocationManager, facilityLayerApi, nav, parent = document.body }) {
    ensureStyle();
    this.facilities = facilities || [];
    this.userLocationManager = userLocationManager;
    this.facilityLayerApi = facilityLayerApi;
    this.nav = nav;
    this.parent = parent;
    this.activeCategory = 'all';

    this.root = document.createElement('div');
    this.root.className = 'dt-npanel';
    this.root.setAttribute('aria-label', 'Nearby Emergency Resources');

    this._render();
    this.parent.appendChild(this.root);

    // Re-render list whenever user location changes
    if (this.userLocationManager) {
      const prevCb = this.userLocationManager.onLocationChange;
      this.userLocationManager.onLocationChange = (loc) => {
        if (prevCb) prevCb(loc);
        this.updateList();
      };
    }
  }

  _render() {
    this.root.innerHTML = `
      <div class="dt-npanel__head">
        <div class="dt-npanel__title">
          <span>🚨 Nearby Resources</span>
        </div>
        <button class="dt-npanel__toggle" title="Collapse / Expand">▾</button>
      </div>
      <div class="dt-npanel__body">
        <div class="dt-npanel__loc-box">
          <div class="dt-npanel__loc-title">
            <span>Selected Reference Location:</span>
            <span id="dtLocCoord" style="font-family:monospace; color:#22d3ee;"></span>
          </div>
          <select id="dtLocPresetSelect" class="dt-npanel__select">
            ${PUDUCHERRY_PRESETS.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}
            <option value="custom" disabled>Custom Map Click / GPS</option>
          </select>
          <button id="dtGpsBtn" class="dt-npanel__gps-btn">
            📡 Locate With Device GPS
          </button>
        </div>
        <div class="dt-npanel__tabs">
          <button class="dt-npanel__tab dt-npanel__tab--active" data-cat="all">All (277)</button>
          <button class="dt-npanel__tab" data-cat="hospital">Hospitals</button>
          <button class="dt-npanel__tab" data-cat="shelter">Shelters</button>
          <button class="dt-npanel__tab" data-cat="fire">Fire Stations</button>
          <button class="dt-npanel__tab" data-cat="rescue">Rescue Points</button>
          <button class="dt-npanel__tab" data-cat="medical">Medical Assistance</button>
        </div>
        <div class="dt-npanel__list" id="dtNearbyList"></div>
        <div class="dt-npanel__foot">
          ⚠️ <b>Disaster Routing Advisory:</b> Distances are direct geodesic calculations. Flooded roads, coastal surge zones, and storm debris may render nearest facilities inaccessible.
        </div>
      </div>
    `;

    // Event listeners
    const toggleBtn = this.root.querySelector('.dt-npanel__toggle');
    toggleBtn.addEventListener('click', () => {
      const min = this.root.classList.toggle('dt-npanel--minimized');
      toggleBtn.textContent = min ? '▸' : '▾';
    });

    const select = this.root.querySelector('#dtLocPresetSelect');
    select.addEventListener('change', (e) => {
      const idx = parseInt(e.target.value, 10);
      if (Number.isFinite(idx) && PUDUCHERRY_PRESETS[idx]) {
        const p = PUDUCHERRY_PRESETS[idx];
        this.userLocationManager.setLocation(p.lon, p.lat, p.name, 'PRESET');
        this.userLocationManager.flyTo(this.nav);
      }
    });

    const gpsBtn = this.root.querySelector('#dtGpsBtn');
    gpsBtn.addEventListener('click', async () => {
      gpsBtn.textContent = '📡 Acquiring GPS fix…';
      try {
        const loc = await this.userLocationManager.requestDeviceLocation();
        gpsBtn.textContent = '✔ Device Located';
        this.userLocationManager.flyTo(this.nav);
        setTimeout(() => { gpsBtn.textContent = '📡 Locate With Device GPS'; }, 3000);
      } catch (err) {
        gpsBtn.textContent = '❌ ' + (err.message || 'GPS denied');
        setTimeout(() => { gpsBtn.textContent = '📡 Locate With Device GPS'; }, 3000);
      }
    });

    const tabs = this.root.querySelectorAll('.dt-npanel__tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('dt-npanel__tab--active'));
        tab.classList.add('dt-npanel__tab--active');
        this.activeCategory = tab.dataset.cat;
        this.updateList();
      });
    });

    this.updateList();
  }

  updateList() {
    const userLoc = this.userLocationManager ? this.userLocationManager.currentLocation : null;
    const coordEl = this.root.querySelector('#dtLocCoord');
    if (coordEl && userLoc) {
      coordEl.textContent = `${userLoc.lat.toFixed(3)}°N, ${userLoc.lon.toFixed(3)}°E`;
    }

    const listEl = this.root.querySelector('#dtNearbyList');
    if (!listEl) return;

    if (!userLoc || !Number.isFinite(userLoc.lon) || !Number.isFinite(userLoc.lat)) {
      listEl.innerHTML = '<div style="padding:16px;text-align:center;color:#94a3b8;">Select a location to rank nearby resources.</div>';
      return;
    }

    // Filter and compute distances
    let filtered = this.facilities.slice();
    if (this.activeCategory !== 'all') {
      filtered = filtered.filter((f) => f.category === this.activeCategory);
    }

    const ranked = filtered.map((f) => {
      const distM = haversineDistanceM(userLoc.lon, userLoc.lat, f.longitude, f.latitude);
      const bearing = compassBearing(userLoc.lon, userLoc.lat, f.longitude, f.latitude);
      const dir = compassDirection(bearing);
      return { facility: f, distM, dir };
    });

    // Sort ascending by distance
    ranked.sort((a, b) => a.distM - b.distM);

    // Render top 35 nearest resources
    const top = ranked.slice(0, 35);
    if (top.length === 0) {
      listEl.innerHTML = '<div style="padding:16px;text-align:center;color:#94a3b8;">No facilities in this category.</div>';
      return;
    }

    listEl.innerHTML = top.map(({ facility: f, distM, dir }) => {
      const cat = getFacilityCategory(f.category);
      const col = getFacilityColor(f);
      const distText = formatDistance(distM);
      const locText = f.address || f.area || f.region || 'Puducherry';

      return `
        <div class="dt-npanel__item" data-id="${f.id}" title="Click to fly to this facility">
          <div class="dt-npanel__item-head">
            <span class="dt-npanel__badge" style="background:${col};">
              ${cat ? cat.legendLabel : f.category}
            </span>
            <span class="dt-npanel__dist">${distText} ${dir}</span>
          </div>
          <div class="dt-npanel__name">${f.name}</div>
          <div class="dt-npanel__desc">${f.type || 'Facility'} · ${locText}</div>
        </div>
      `;
    }).join('');

    // Clicking an item flies the camera to the facility and opens its detailed popup
    listEl.querySelectorAll('.dt-npanel__item').forEach((itemEl) => {
      itemEl.addEventListener('click', () => {
        const id = itemEl.dataset.id;
        if (this.facilityLayerApi && this.facilityLayerApi.focus) {
          this.facilityLayerApi.focus(id, this.nav);
        }
      });
    });
  }

  destroy() {
    this.root.remove();
  }
}
