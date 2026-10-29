/**
 * FacilityPopup — small glass information card anchored to a facility on the map (follows it while the camera moves).
 * Fields per category follow docs/REQUIREMENTS_FACILITIES_FOUR_CATEGORIES.md. The card never blocks camera interaction
 * outside itself.
 */
import * as Cesium from 'cesium';
import { getFacilityCategory, getFacilityColor } from '../../../config/facilityCategories.js';

import { haversineDistanceM, formatDistance, compassBearing, compassDirection } from '../../../geo/distance.js';

const STYLE_ID = 'dt-facility-popup-style';
const CSS = `
.dt-fpop{position:absolute;z-index:40;min-width:280px;max-width:360px;transform:translate(-50%,calc(-100% - 26px));pointer-events:auto;
  background:rgba(8,18,36,.93);color:#e2f2ff;border:1px solid rgba(255,255,255,.14);border-left:4px solid var(--fc,#ef4444);border-radius:10px;
  box-shadow:0 12px 32px rgba(0,0,0,.65);backdrop-filter:blur(10px);font:12px/1.4 'IBM Plex Sans','Segoe UI',system-ui,sans-serif}
.dt-fpop:after{content:'';position:absolute;left:50%;bottom:-8px;margin-left:-8px;border:8px solid transparent;border-bottom:0;border-top-color:rgba(8,18,36,.93)}
.dt-fpop__head{display:flex;gap:8px;align-items:flex-start;padding:10px 12px 6px;border-bottom:1px solid rgba(255,255,255,.08)}
.dt-fpop__cat{font:700 10.5px/1 'Rajdhani','IBM Plex Sans',sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--fc,#ef4444);margin-bottom:3px}
.dt-fpop__name{font:600 14px/1.2 'IBM Plex Sans',sans-serif;color:#fff}
.dt-fpop__x{margin-left:auto;border:0;background:transparent;color:#9fb8cc;font-size:18px;line-height:1;cursor:pointer;padding:0 4px}
.dt-fpop__x:hover{color:#fff}
.dt-fpop__rows{padding:8px 12px 6px;display:grid;grid-template-columns:auto 1fr;gap:4px 10px}
.dt-fpop__k{color:#8fb4c9;white-space:nowrap;font-size:11.5px}
.dt-fpop__v{color:#e8f6ff;font-size:11.5px}
.dt-fpop__actions{padding:6px 12px 8px;display:flex;gap:8px;align-items:center}
.dt-fpop__btn{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:5px;background:rgba(34,211,238,.16);color:#38bdf8;
  border:1px solid rgba(56,189,248,.35);font-size:11px;font-weight:600;text-decoration:none;cursor:pointer;transition:background 0.2s}
.dt-fpop__btn:hover{background:rgba(34,211,238,.3)}
.dt-fpop__safety{margin:0 12px 6px;padding:5px 8px;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.3);border-radius:5px;color:#fca5a5;font-size:10.5px;line-height:1.3}
.dt-fpop__note{padding:4px 12px 9px;color:#819cb4;font-size:10.5px;border-top:1px solid rgba(255,255,255,.06)}
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const loc = (f) => {
  const parts = [f.address, f.area ? `near ${f.area}` : null].filter(Boolean);
  return `${parts.join(' · ') || 'Puducherry urban region'} (${f.latitude.toFixed(5)}° N, ${f.longitude.toFixed(5)}° E)`;
};

/**
 * Computes distance and direction string from user location.
 */
function getDistanceInfo(f, userLoc) {
  if (!userLoc || !Number.isFinite(userLoc.lon) || !Number.isFinite(userLoc.lat)) {
    return 'User location not selected';
  }
  const distM = haversineDistanceM(userLoc.lon, userLoc.lat, f.longitude, f.latitude);
  const bearing = compassBearing(userLoc.lon, userLoc.lat, f.longitude, f.latitude);
  const dir = compassDirection(bearing);
  return `${formatDistance(distM)} ${dir} (from ${userLoc.name || 'selected point'})`;
}

/** Popup rows for a facility, by category with verified data standards. */
export function facilityRows(f, userLoc = null) {
  const distanceStr = getDistanceInfo(f, userLoc);
  const contactStr = f.phone || f.contact || 'Official Emergency Control: 112 / 108 / 1077 (UT Helpline)';
  const operationalStr = f.status ? `${f.status}` : 'Operational (Standard baseline · Live telemetry unverified)';

  switch (f.category) {
    case 'hospital':
      return [
        ['Facility name', f.name],
        ['Category', 'Hospital (Primary Acute Care)'],
        ['Address / Location', loc(f)],
        ['Distance', distanceStr],
        ['Facility Type', f.type || 'General Hospital'],
        ['Contact info', contactStr],
        ['Ownership', f.ownership ? `${f.ownership}` : 'Public / Institutional'],
        ['Operational Status', operationalStr],
      ];
    case 'medical':
      return [
        ['Facility name', f.name],
        ['Category', 'Medical Assistance / PHC / Clinic'],
        ['Address / Location', loc(f)],
        ['Distance', distanceStr],
        ['Service Type', f.type || 'Primary Health Centre / Clinic'],
        ['Contact info', contactStr],
        ['Operational Status', operationalStr],
      ];
    case 'fire':
      return [
        ['Station name', f.name],
        ['Category', 'Fire & Rescue Station'],
        ['Address / Location', loc(f)],
        ['Distance', distanceStr],
        ['Emergency Hotline', 'Fire Emergency: 101 / 112'],
        ['Response Role', f.description || 'Fire suppression, flood water rescue & evacuation support'],
        ['Operational Status', operationalStr],
      ];
    case 'rescue':
      return [
        ['Rescue Unit', f.name],
        ['Category', 'Rescue Point / First Responder'],
        ['Address / Location', loc(f)],
        ['Distance', distanceStr],
        ['Unit Type', f.type || 'Emergency Rescue Coordination / First Responder'],
        ['Disaster Role', f.description || 'Local coordination, evacuation staging & crowd safety'],
        ['Contact / Dispatch', 'Disaster Control: 1077 / 112'],
        ['Operational Status', operationalStr],
      ];
    case 'shelter':
      return [
        ['Shelter Name', f.name],
        ['Category', 'Emergency Shelter & Relief Centre'],
        ['Address / Location', loc(f)],
        ['Distance', distanceStr],
        ['Facility Type', f.type || 'Community / Institutional Shelter'],
        ['Estimated Capacity', f.capacity ? `${f.capacity} persons (${f.capacityBasis || 'estimated'})` : 'Capacity data pending verification'],
        ['Emergency Status', f.status || 'Candidate relief accommodation'],
      ];
    default:
      return [
        ['Name', f.name],
        ['Category', f.category],
        ['Location', loc(f)],
        ['Distance', distanceStr],
      ];
  }
}

export class FacilityPopup {
  constructor(viewer, parentEl) {
    ensureStyle();
    this.viewer = viewer;
    this.scene = viewer.scene;
    this.el = document.createElement('div');
    this.el.className = 'dt-fpop';
    this.el.style.display = 'none';
    this.el.setAttribute('role', 'dialog');
    parentEl.appendChild(this.el);
    this.position = null;
    this.onClose = null;
    this._tmp = new Cesium.Cartesian2();
    this._post = () => this._place();
    this.scene.postRender.addEventListener(this._post);
    this._key = (e) => { if (e.key === 'Escape' && this.isOpen()) this.hide(true); };
    window.addEventListener('keydown', this._key);
  }

  isOpen() {
    return this.el.style.display !== 'none';
  }

  show(facility, position, userLoc = null) {
    const cat = getFacilityCategory(facility.category);
    this.el.style.setProperty('--fc', getFacilityColor(facility));
    const rows = facilityRows(facility, userLoc)
      .map(([k, v]) => `<div class="dt-fpop__k">${esc(k)}</div><div class="dt-fpop__v">${esc(v)}</div>`)
      .join('');
    const precise = facility.locationPrecision === 'locality' ? ' · location approximate (locality)' : '';

    const navUrl = userLoc && Number.isFinite(userLoc.lon)
      ? `https://www.google.com/maps/dir/?api=1&origin=${userLoc.lat},${userLoc.lon}&destination=${facility.latitude},${facility.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${facility.latitude},${facility.longitude}`;

    this.el.innerHTML = `
      <div class="dt-fpop__head">
        <div>
          <div class="dt-fpop__cat">${esc(cat ? cat.legendLabel : facility.category)}</div>
          <div class="dt-fpop__name">${esc(facility.name)}</div>
        </div>
        <button class="dt-fpop__x" aria-label="Close">×</button>
      </div>
      <div class="dt-fpop__rows">${rows}</div>
      <div class="dt-fpop__actions">
        <a class="dt-fpop__btn" href="${navUrl}" target="_blank" rel="noopener noreferrer">
          🧭 Open Safe Navigation
        </a>
      </div>
      <div class="dt-fpop__safety">
        ⚠️ <b>Safety Notice:</b> Route safety is unverified during active flood, surge or storm conditions. Follow official evacuation directives.
      </div>
      <div class="dt-fpop__note">Source: ${esc(facility.source || 'OpenStreetMap')}${esc(precise)}${facility.region ? ' · ' + esc(facility.region) : ''}</div>`;
    this.el.querySelector('.dt-fpop__x').addEventListener('click', () => this.hide(true));
    this.position = position;
    this.el.style.display = 'block';
    this._place();
  }

  hide(byUser = false) {
    this.el.style.display = 'none';
    this.position = null;
    if (byUser && this.onClose) this.onClose();
  }

  _place() {
    if (!this.position || !this.isOpen()) return;
    const p = this.scene.cartesianToCanvasCoordinates(this.position, this._tmp);
    const canvas = this.scene.canvas;
    if (!p || p.x < -50 || p.y < -50 || p.x > canvas.clientWidth + 50 || p.y > canvas.clientHeight + 50) {
      this.el.style.visibility = 'hidden';
      return;
    }
    this.el.style.visibility = 'visible';
    const rect = canvas.getBoundingClientRect();
    this.el.style.left = `${rect.left + p.x}px`;
    this.el.style.top = `${rect.top + p.y}px`;
  }

  destroy() {
    this.scene.postRender.removeEventListener(this._post);
    window.removeEventListener('keydown', this._key);
    this.el.remove();
  }
}
