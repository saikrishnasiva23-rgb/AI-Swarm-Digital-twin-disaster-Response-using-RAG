/**
 * 3D map navigation system (lead-written, verified). Usage:
 *   import { createNavigation } from './navigation/index.js';
 *   const nav = createNavigation(viewer, { initialView, groundHeight });   // uses the EXISTING viewer only
 *   const panel = mountCameraPanel(nav, document.body, { floating: true });
 */
export { NavigationController, TouchGestures, NAV_DEFAULTS } from './NavigationController.js';
export { mountCameraPanel } from './CameraPanel.js';
export * as viewMath from './viewMath.js';

import { NavigationController } from './NavigationController.js';

/** Create the navigation controller on an existing Cesium viewer. */
export function createNavigation(viewer, options = {}) {
  if (!viewer || !viewer.scene) throw new Error('createNavigation: a Cesium.Viewer is required');
  return new NavigationController(viewer, options);
}
