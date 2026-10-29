/**
 * FacilityPanel — one compact command-centre card with the facility LEGEND and the four category FILTERS
 * (☑ Hospitals ☑ Fire Agencies ☑ Rescue ☑ Relief Homes / Shelters) with live counts. Colours come from facilityCategories.js.
 */
import { FACILITY_CATEGORIES } from '../../../config/facilityCategories.js';

const STYLE_ID = 'dt-facility-panel-style';
const CSS = `
.dt-fpanel{position:fixed;left:14px;top:14px;z-index:30;width:248px;box-sizing:border-box;color:#e2f2ff;
  background:rgba(8,18,36,.78);border:1px solid rgba(34,211,238,.35);border-radius:10px;backdrop-filter:blur(8px);
  box-shadow:0 6px 24px rgba(0,0,0,.35);font:12px/1.3 'IBM Plex Sans','Segoe UI',system-ui,sans-serif;user-select:none}
.dt-fpanel__head{display:flex;align-items:center;gap:6px;padding:7px 10px;border-bottom:1px solid rgba(34,211,238,.18)}
.dt-fpanel__title{flex:1;font:700 11px/1 'Rajdhani','IBM Plex Sans',sans-serif;letter-spacing:.16em;color:#22d3ee;text-transform:uppercase}
.dt-fpanel__fold{border:0;background:transparent;color:#22d3ee;cursor:pointer;font-size:13px;padding:0 3px}
.dt-fpanel__body{padding:6px 8px 8px}
.dt-fpanel--collapsed .dt-fpanel__body{display:none}
.dt-fpanel__row{display:flex;align-items:center;gap:8px;padding:5px 4px;border-radius:7px;cursor:pointer}
.dt-fpanel__row:hover{background:rgba(255,255,255,.06)}
.dt-fpanel__row input{accent-color:var(--c);width:15px;height:15px;margin:0;cursor:pointer}
.dt-fpanel__dot{width:13px;height:13px;border-radius:50%;background:var(--c);box-shadow:0 0 0 2px #fff,0 0 0 3px rgba(0,0,0,.6);flex:none}
.dt-fpanel__name{flex:1;font-weight:600}
.dt-fpanel__count{font:600 11px 'IBM Plex Mono',monospace;color:#9fb8cc}
.dt-fpanel__foot{margin-top:4px;padding:5px 4px 0;border-top:1px solid rgba(255,255,255,.08);color:#8fb4c9;font-size:10.5px;line-height:1.35}
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

/**
 * @param {import('./FacilityLayer.js').FacilityLayer} layer
 * @param {{dataset:object, rendered:object}} counts
 */
export function mountFacilityPanel(layer, counts, parent = document.body) {
  ensureStyle();
  const root = document.createElement('section');
  root.className = 'dt-fpanel';
  root.setAttribute('aria-label', 'Disaster-response facilities');
  root.innerHTML = `<div class="dt-fpanel__head"><span class="dt-fpanel__title">Emergency facilities</span>
    <button class="dt-fpanel__fold" aria-label="Collapse">▾</button></div><div class="dt-fpanel__body"></div>`;
  const body = root.querySelector('.dt-fpanel__body');
  for (const cat of FACILITY_CATEGORIES) {
    const row = document.createElement('label');
    row.className = 'dt-fpanel__row';
    row.style.setProperty('--c', cat.color);
    row.title = `${cat.legendLabel} — every ${cat.label.toLowerCase()} marker uses this one colour`;
    row.innerHTML = `<input type="checkbox" checked data-category="${cat.id}"><span class="dt-fpanel__dot"></span>
      <span class="dt-fpanel__name">${cat.legendLabel}</span><span class="dt-fpanel__count">${counts.rendered[cat.id] ?? 0}</span>`;
    row.querySelector('input').addEventListener('change', (e) => layer.setVisible(cat.id, e.target.checked));
    body.appendChild(row);
  }
  const foot = document.createElement('div');
  foot.className = 'dt-fpanel__foot';
  foot.textContent = `${counts.dataset.total} facilities from verified available data (OpenStreetMap) · may not include every facility · click a marker for details`;
  body.appendChild(foot);
  const fold = root.querySelector('.dt-fpanel__fold');
  fold.addEventListener('click', () => {
    const c = root.classList.toggle('dt-fpanel--collapsed');
    fold.textContent = c ? '▸' : '▾';
  });
  parent.appendChild(root);
  return { el: root, destroy: () => root.remove() };
}
