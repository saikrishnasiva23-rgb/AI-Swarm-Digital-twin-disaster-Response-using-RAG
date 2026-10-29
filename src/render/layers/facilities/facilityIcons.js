/**
 * Canvas-generated facility icons (no external images). One icon per category: a disc in the category colour with a white
 * glyph and a white + dark outline so it stands out on satellite imagery and 3D buildings. Also a selection ring.
 */
import { FACILITY_CATEGORIES } from '../../../config/facilityCategories.js';

const SIZE = 64; // drawn size; billboards display it at ~34-42 px
const cache = new Map();

function glyph(ctx, kind) {
  const c = SIZE / 2;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'cross') {
    const a = 7.5;
    const b = 20;
    ctx.fillRect(c - a, c - b, 2 * a, 2 * b);
    ctx.fillRect(c - b, c - a, 2 * b, 2 * a);
  } else if (kind === 'plus') {
    const a = 5.5;
    const b = 16;
    ctx.fillRect(c - a, c - b, 2 * a, 2 * b);
    ctx.fillRect(c - b, c - a, 2 * b, 2 * a);
  } else if (kind === 'flame') {
    ctx.beginPath();
    ctx.moveTo(c, c - 21);
    ctx.bezierCurveTo(c + 6, c - 10, c + 17, c - 4, c + 15, c + 8);
    ctx.bezierCurveTo(c + 13, c + 19, c + 3, c + 22, c, c + 22);
    ctx.bezierCurveTo(c - 3, c + 22, c - 13, c + 19, c - 15, c + 8);
    ctx.bezierCurveTo(c - 16, c - 2, c - 8, c - 6, c - 6, c - 14);
    ctx.bezierCurveTo(c - 2, c - 9, c - 1, c - 6, c, c - 21);
    ctx.fill();
  } else if (kind === 'lifering') {
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(c, c, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const ang = Math.PI / 4 + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(ang) * 9, c + Math.sin(ang) * 9);
      ctx.lineTo(c + Math.cos(ang) * 21, c + Math.sin(ang) * 21);
      ctx.stroke();
    }
  } else if (kind === 'house') {
    ctx.beginPath();
    ctx.moveTo(c, c - 20);
    ctx.lineTo(c + 20, c - 2);
    ctx.lineTo(c + 14, c - 2);
    ctx.lineTo(c + 14, c + 18);
    ctx.lineTo(c - 14, c + 18);
    ctx.lineTo(c - 14, c - 2);
    ctx.lineTo(c - 20, c - 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(c - 5, c + 5, 10, 13);
  }
}

/** Icon canvas for a category id (cached). */
export function facilityIcon(categoryId) {
  if (cache.has(categoryId)) return cache.get(categoryId);
  const cat = FACILITY_CATEGORIES.find((c) => c.id === categoryId);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const c = SIZE / 2;
  // soft shadow
  ctx.beginPath();
  ctx.arc(c, c + 2, 29, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fill();
  // white outer ring + dark hairline for contrast on any background
  ctx.beginPath();
  ctx.arc(c, c, 29, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(8,18,36,0.85)';
  ctx.stroke();
  // category disc
  ctx.beginPath();
  ctx.arc(c, c, 25, 0, Math.PI * 2);
  ctx.fillStyle = cat ? cat.color : '#9ca3af';
  ctx.fill();
  glyph(ctx, cat ? cat.glyph : 'cross');
  cache.set(categoryId, canvas);
  return canvas;
}

/** Glowing selection ring in a given colour (cached per colour). */
export function selectionRing(color) {
  const key = `ring:${color}`;
  if (cache.has(key)) return cache.get(key);
  const S = 96;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.lineWidth = 5;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 36, 0, Math.PI * 2);
  ctx.stroke();
  cache.set(key, canvas);
  return canvas;
}

const urlCache = new Map();
/**
 * Data-URL form of a category icon. Cesium's billboard texture atlas de-duplicates images by URL, so every marker of a
 * category shares ONE atlas entry (passing the canvas object would create a separate copy per billboard).
 */
export function facilityIconUrl(categoryId) {
  if (!urlCache.has(categoryId)) urlCache.set(categoryId, facilityIcon(categoryId).toDataURL('image/png'));
  return urlCache.get(categoryId);
}

/** Data-URL form of the selection ring (shared atlas entry per colour). */
export function selectionRingUrl(color) {
  const key = `ring:${color}`;
  if (!urlCache.has(key)) urlCache.set(key, selectionRing(color).toDataURL('image/png'));
  return urlCache.get(key);
}
