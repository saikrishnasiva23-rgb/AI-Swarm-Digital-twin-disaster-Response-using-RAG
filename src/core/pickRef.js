/**
 * PickRef helpers (FOUNDATION) - ARCHITECTURE section 12.2.
 *
 * Every pickable Cesium primitive/entity `id` MUST be a PickRef:
 *   `{ layer:'buildings', kind:'building', id:'w123', index?:number, extra?:{} }`
 * These helpers keep creation/comparison consistent between render layers, selection and inspector code.
 * No DOM, no Cesium.
 */
import { PICK_KINDS } from '../config/enums.js';

/**
 * Build a PickRef.
 * @param {string} layer layer id (e.g. 'hospitals')
 * @param {string} kind one of PICK_KINDS ('building','road','hospital',...)
 * @param {string} id dataset feature id
 * @param {number} [index] dense index (building store index, road edge index, ...)
 * @param {object} [extra] extra layer-specific data
 * @returns {{layer:string, kind:string, id:string, index?:number, extra?:object}}
 */
export function makePickRef(layer, kind, id, index, extra) {
  const ref = { layer, kind, id };
  if (index !== undefined && index !== null) ref.index = index;
  if (extra !== undefined && extra !== null) ref.extra = extra;
  return ref;
}

/**
 * @param {*} x
 * @returns {boolean} true when `x` looks like a PickRef (string layer/kind/id and a known kind)
 */
export function isPickRef(x) {
  return !!x && typeof x === 'object' && typeof x.layer === 'string' && typeof x.kind === 'string'
    && x.id !== undefined && x.id !== null && PICK_KINDS.includes(x.kind);
}

/**
 * Stable string key `layer:kind:id` for maps/sets.
 * @param {{layer:string,kind:string,id:string}} ref
 * @returns {string}
 */
export function pickRefKey(ref) {
  return `${ref.layer}:${ref.kind}:${ref.id}`;
}

/**
 * Whether two refs identify the same object (null-safe).
 * @param {object|null|undefined} a
 * @param {object|null|undefined} b
 * @returns {boolean}
 */
export function samePickRef(a, b) {
  if (!a || !b) return !a && !b;
  return a.layer === b.layer && a.kind === b.kind && String(a.id) === String(b.id);
}
