/**
 * FacilityLayer — renders the central facility dataset on the EXISTING Cesium viewer.
 * Per category: one BillboardCollection (icon) + one LabelCollection (name). Colour comes only from getFacilityColor().
 * Markers sit on the sampled terrain height (exact, see refineHeights), never hidden by terrain/buildings (disableDepthTestDistance), and scale with distance so
 * they stay legible from the city overview down to street level. Status never changes a marker's colour.
 */
import * as Cesium from 'cesium';
import { FACILITY_CATEGORIES, getFacilityColor } from '../../../config/facilityCategories.js';
import { facilityIconUrl, selectionRingUrl } from './facilityIcons.js';

// Markers sit a few metres above the sampled ground so they never z-fight with terrain/imagery.
const LIFT_M = 3;
const LABEL_FONT = '600 13px "IBM Plex Sans", "Segoe UI", system-ui, sans-serif';

export class FacilityLayer {
  /**
   * @param {Cesium.Viewer} viewer existing viewer
   * @param {object[]} facilities validated records from loadFacilities()
   */
  constructor(viewer, facilities, { groundHeight = null } = {}) {
    this.groundHeight = groundHeight;
    this.viewer = viewer;
    this.scene = viewer.scene;
    this.facilities = facilities;
    this.byCategory = new Map();
    this.byId = new Map();
    this.visible = new Map();
    this.selected = null;
    this.unknownCategory = [];

    for (const cat of FACILITY_CATEGORIES) {
      const billboards = this.scene.primitives.add(new Cesium.BillboardCollection({ scene: this.scene }));
      const labels = this.scene.primitives.add(new Cesium.LabelCollection({ scene: this.scene }));
      this.byCategory.set(cat.id, { cat, billboards, labels, items: [] });
      this.visible.set(cat.id, true);
    }
    this.ring = this.scene.primitives.add(new Cesium.BillboardCollection({ scene: this.scene }));
    // re-place markers whenever the terrain changes (e.g. world terrain or the DEM terrain arrives after the markers)
    this._removeTerrainListener = this.scene.globe.terrainProviderChanged.addEventListener(() => {
      this.refineHeights().then((how) => console.info(`[Facilities] marker heights re-sampled after terrain change: ${how}`));
    });

    facilities.forEach((f, index) => {
      const css = getFacilityColor(f);
      const group = this.byCategory.get(f.category);
      if (!css || !group) { this.unknownCategory.push(f.id); return; }
      const position = Cesium.Cartesian3.fromDegrees(f.longitude, f.latitude, this._initialHeight(f) + LIFT_M);
      const featured = !!f.featured;
      const size = featured ? 42 : 34;
      const id = { kind: 'facility', category: f.category, id: f.id, index };
      const billboard = group.billboards.add({
        position,
        image: facilityIconUrl(f.category),
        width: size,
        height: size,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        scaleByDistance: new Cesium.NearFarScalar(1500, 1.15, 60000, 0.45),
        id,
      });
      const color = Cesium.Color.fromCssColorString(css);
      const label = group.labels.add({
        position,
        text: f.name.length > 42 ? `${f.name.slice(0, 40)}…` : f.name,
        font: LABEL_FONT,
        fillColor: Cesium.Color.lerp(color, Cesium.Color.WHITE, 0.45, new Cesium.Color()),
        outlineColor: Cesium.Color.fromCssColorString('#060d1a').withAlpha(0.92),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -(size / 2 + 6)),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, featured ? 14000 : 2800),
        id,
      });
      const item = { facility: f, billboard, label, baseSize: size };
      group.items.push(item);
      this.byId.set(f.id, item);
    });
  }

  /** Show/hide one whole category (nothing else is touched). */
  setVisible(categoryId, visible) {
    const group = this.byCategory.get(categoryId);
    if (!group) return;
    this.visible.set(categoryId, !!visible);
    group.billboards.show = !!visible;
    group.labels.show = !!visible;
    if (!visible && this.selected && this.selected.facility.category === categoryId) this.clearSelection();
    this.scene.requestRender();
  }

  isVisible(categoryId) {
    return this.visible.get(categoryId) !== false;
  }

  /** Counts of markers actually created and added to the viewer (per category) and currently shown. */
  getCounts() {
    const rendered = {};
    const visible = {};
    let total = 0;
    let visibleTotal = 0;
    for (const [id, g] of this.byCategory) {
      rendered[id] = g.billboards.length;
      visible[id] = g.billboards.show ? g.billboards.length : 0;
      total += rendered[id];
      visibleTotal += visible[id];
    }
    rendered.total = total;
    visible.total = visibleTotal;
    return { rendered, visible, unknownCategory: this.unknownCategory.slice() };
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  /** Highlight one facility: enlarge its marker, show its label, draw a glowing ring in its category colour. */
  select(id) {
    this.clearSelection();
    const item = this.byId.get(id);
    if (!item) return null;
    this.selected = item;
    item.billboard.width = item.baseSize * 1.3;
    item.billboard.height = item.baseSize * 1.3;
    item.label.distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, 1e7);
    this.ring.add({
      position: item.billboard.position,
      image: selectionRingUrl(getFacilityColor(item.facility)),
      width: item.baseSize * 2.1,
      height: item.baseSize * 2.1,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      scaleByDistance: new Cesium.NearFarScalar(1500, 1.15, 60000, 0.45),
    });
    this.scene.requestRender();
    return item;
  }

  clearSelection() {
    if (!this.selected) return;
    const item = this.selected;
    item.billboard.width = item.baseSize;
    item.billboard.height = item.baseSize;
    item.label.distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, item.facility.featured ? 14000 : 2800);
    this.ring.removeAll();
    this.selected = null;
    this.scene.requestRender();
  }

  /** World position of a facility at ground level (for popups / camera focus). */
  groundPosition(item) {
    return item.billboard.position;
  }

  _initialHeight(f) {
    if (this.groundHeight) {
      const h = this.groundHeight(f.longitude, f.latitude);
      if (Number.isFinite(h)) return h;
    }
    const h = this.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(f.longitude, f.latitude));
    return Number.isFinite(h) && h > -1500 && h < 9000 ? h : 0;
  }

  /**
   * Place every marker exactly on the terrain: sample the most detailed terrain once for all facilities
   * (or use the supplied groundHeight(lon,lat) function), then move billboards/labels. Never auto-clamps
   * (CLAMP_TO_GROUND against coarse tiles was observed to put markers tens of metres off).
   */
  async refineHeights() {
    const items = [...this.byId.values()];
    let heights = null;
    if (!this.groundHeight) {
      try {
        const cartos = items.map((it) => Cesium.Cartographic.fromDegrees(it.facility.longitude, it.facility.latitude));
        const res = await Cesium.sampleTerrainMostDetailed(this.scene.globe.terrainProvider, cartos);
        heights = res.map((c) => c.height);
      } catch (e) {
        heights = null;
      }
    }
    items.forEach((it, i) => {
      let h = heights ? heights[i] : this._initialHeight(it.facility);
      if (!Number.isFinite(h)) h = this._initialHeight(it.facility);
      const p = Cesium.Cartesian3.fromDegrees(it.facility.longitude, it.facility.latitude, h + LIFT_M);
      it.billboard.position = p;
      it.label.position = p;
    });
    if (this.selected) this.ring.get(0) && (this.ring.get(0).position = this.selected.billboard.position);
    this.scene.requestRender();
    return heights ? "terrain-sampled" : "approximate";
  }

  destroy() {
    if (this._removeTerrainListener) this._removeTerrainListener();
    for (const g of this.byCategory.values()) {
      this.scene.primitives.remove(g.billboards);
      this.scene.primitives.remove(g.labels);
    }
    this.scene.primitives.remove(this.ring);
    this.byCategory.clear();
    this.byId.clear();
  }
}
