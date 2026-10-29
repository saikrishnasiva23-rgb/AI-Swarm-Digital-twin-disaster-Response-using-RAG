/**
 * Disaster-response facility system: data -> validation -> Cesium markers -> legend/filters -> popups -> counts.
 * Usage: const fac = await mountFacilities(viewer);  (uses the EXISTING viewer; never creates another)
 */
import * as Cesium from 'cesium';
import { loadFacilities } from './loadFacilities.js';
import { FacilityLayer } from './FacilityLayer.js';
import { FacilityPopup } from './FacilityPopup.js';
import { mountFacilityPanel } from './FacilityPanel.js';

export { loadFacilities, FacilityLayer, FacilityPopup, mountFacilityPanel };

export async function mountFacilities(viewer, { parent = document.body, onError, groundHeight = null, getUserLocation = null } = {}) {
  let data;
  try {
    data = await loadFacilities();
  } catch (err) {
    console.error('[Facilities] could not load the facility dataset', err);
    onError?.(err);
    return null;
  }
  const layer = new FacilityLayer(viewer, data.facilities, { groundHeight });
  layer.refineHeights().then((how) => console.info(`[Facilities] marker heights: ${how}`));
  const counts = { dataset: data.counts, ...layer.getCounts() };
  console.info(`[Facilities] Dataset facilities: ${counts.dataset.total} / Rendered Cesium facilities: ${counts.rendered.total}`);
  if (counts.dataset.total !== counts.rendered.total) {
    console.error('[Facilities] RENDER MISMATCH', counts);
  }
  const panel = mountFacilityPanel(layer, counts, parent);
  const popup = new FacilityPopup(viewer, parent);
  popup.onClose = () => layer.clearSelection();

  // click a marker -> highlight + popup (Cesium only fires LEFT_CLICK when the pointer did not drag, so orbiting is unaffected)
  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  const pickFacility = (pos) => {
    const picked = viewer.scene.pick(pos);
    const id = picked && picked.id;
    return id && id.kind === 'facility' ? id : null;
  };
  const open = (facilityId) => {
    const item = layer.select(facilityId);
    if (!item) return null;
    const userLoc = getUserLocation ? getUserLocation() : null;
    popup.show(item.facility, layer.groundPosition(item), userLoc);
    return item;
  };
  handler.setInputAction((ev) => {
    const id = pickFacility(ev.position);
    if (id) open(id.id);
    else if (popup.isOpen()) { popup.hide(); layer.clearSelection(); }
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  let hoverCursor = false;
  handler.setInputAction((ev) => {
    const over = !!pickFacility(ev.endPosition);
    if (over !== hoverCursor) {
      hoverCursor = over;
      viewer.scene.canvas.style.cursor = over ? 'pointer' : '';
    }
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  const api = {
    layer,
    panel,
    popup,
    data,
    counts: () => ({ dataset: data.counts, ...layer.getCounts() }),
    open,
    /** fly to a facility, highlight it and open its popup */
    focus(facilityId, nav) {
      const item = layer.get(facilityId);
      if (!item) return false;
      const f = item.facility;
      if (nav && nav.flyToView) nav.flyToView({ lon: f.longitude, lat: f.latitude, range: 900, headingDeg: 0, pitchDeg: -45 }, { duration: 1.8, onComplete: () => open(facilityId) });
      else open(facilityId);
      return true;
    },
    destroy() {
      handler.destroy();
      popup.destroy();
      panel.destroy();
      layer.destroy();
    },
  };
  window.__facilities = { dataset: data.counts, ...layer.getCounts() };
  window.__facilityLayer = api;
  return api;
}
