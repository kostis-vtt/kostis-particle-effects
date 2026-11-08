// Where a particle's shape is on the map: its image square (centre, half sizes, turn), its outline in scene
// coordinates, points spread over it (is any of it in view?), the edge an obstacle follows, and how to move the token's
// centre without moving the shape.

import {FLAG_PARTICLE, MODULE_ID} from "./const.js";
import {cachedField, fieldContours, fitOutline, insidePoints, normalizeOutline, outlineKey, outlinePoints, outlineShape} from "./outline.js";
import {normalizePreset} from "./presets.js";

/** How far inside its square a shape is kept when the centre moves (its points stay clear of the square's edge). */
const KEEP_IN = 0.98;

/** Presets normalized lately, by the saved preset (a change saves a new one). Read-only: shared by every caller. */
const normalized = new WeakMap();

/** A particle's preset (normalized), or null for other tokens. */
export function presetOf(doc) {
  const p = doc?.getFlag?.(MODULE_ID, FLAG_PARTICLE)?.preset;
  if ( !p || (typeof p !== "object") ) return null;
  let n = normalized.get(p);
  if ( !n ) normalized.set(p, n = normalizePreset(p));
  return n;
}

/** The outline a look is drawn in: its own, or the plain circle (as big as the plain look). */
export function outlineOf(preset) {
  return normalizeOutline(preset?.outline) ?? outlineShape("circle");
}

/**
 * The particle's image square on the map. `data` overrides the document's position, size, turn and image scale
 * (`scaleX`, `scaleY`): a planned change, or where it is saved rather than drawn.
 * @returns {{c: {x: number, y: number}, half: number, hx: number, hy: number, cos: number, sin: number, grid: number}}
 */
export function frameOf(doc, data={}) {
  const grid = doc.parent?.dimensions?.size ?? canvas?.dimensions?.size ?? 100;
  const x = data.x ?? doc.x;
  const y = data.y ?? doc.y;
  const width = data.width ?? doc.width;
  const height = data.height ?? doc.height;
  // Where Foundry draws the token, and how big (on hex grids rows overlap: not width × grid)
  const size = (typeof doc.getSize === "function") ? doc.getSize({width, height}) : {width: width * grid, height: height * grid};
  const c = (typeof doc.getCenterPoint === "function") ? doc.getCenterPoint({x, y, width, height})
    : {x: x + (size.width / 2), y: y + (size.height / 2)};
  const half = Math.min(size.width, size.height) / 2;
  const lock = data.lockRotation ?? doc.lockRotation;
  const angle = lock ? 0 : (((data.rotation ?? doc.rotation ?? 0) * Math.PI) / 180);
  const sx = (data.scaleX ?? doc.texture?.scaleX) || 1;
  const sy = (data.scaleY ?? doc.texture?.scaleY) || 1;
  return {c: {x: c.x, y: c.y}, half, grid, hx: half * sx, hy: half * sy, cos: Math.cos(angle), sin: Math.sin(angle)};
}

/** A point of the square (-1..1) on the map. */
export function toWorld(f, p) {
  const x = p.x * f.hx;
  const y = p.y * f.hy;
  return {x: f.c.x + (x * f.cos) - (y * f.sin), y: f.c.y + (x * f.sin) + (y * f.cos)};
}

/** A point of the map in the square (-1..1). */
export function toLocal(f, w) {
  const dx = w.x - f.c.x;
  const dy = w.y - f.c.y;
  return {x: ((dx * f.cos) + (dy * f.sin)) / f.hx, y: ((-dx * f.sin) + (dy * f.cos)) / f.hy};
}

/** Sample points of shapes worked out lately, in the square (-1..1): a shape keeps them wherever it is. */
const samples = new Map();

function localSamples(outline) {
  const key = outlineKey(outline);
  let out = samples.get(key);
  if ( out ) return out;
  const pts = outlinePoints(outline, 6);
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  out = [];
  // A 5×5 grid over its box, where it is inside the shape
  for ( let j = 0; j < 5; j++ ) {
    for ( let i = 0; i < 5; i++ ) {
      const p = {x: x0 + ((w * (i + 0.5)) / 5), y: y0 + ((h * (j + 0.5)) / 5)};
      if ( insidePoints(pts, p) ) out.push(p);
    }
  }
  // And sixteen points round its edge
  const step = Math.max(1, Math.floor(pts.length / 16));
  for ( let k = 0; k < pts.length; k += step ) out.push(pts[k]);
  samples.set(key, out);
  if ( samples.size > 64 ) samples.delete(samples.keys().next().value);
  return out;
}

/**
 * Points spread over a particle's shape (inside it and along its edge), to ask whether any of it can be seen.
 * @returns {{x: number, y: number}[]}
 */
export function shapeSamplePoints(doc, {data, preset=presetOf(doc)}={}) {
  const f = frameOf(doc, data);
  return localSamples(outlineOf(preset)).map(p => toWorld(f, p));
}

/**
 * The loops where a particle's look reaches a radius (1: its outline; a rune circle's glyph band is at its size), on
 * the map. A molded look's loops follow its shape (every look is drawn in its field), a plain one's is a circle.
 * @returns {{x: number, y: number}[][]}
 */
export function shapeLoops(doc, level, {data, preset=presetOf(doc)}={}) {
  if ( !preset ) return [];
  const f = frameOf(doc, data);
  const outline = normalizeOutline(preset.outline);
  let loops;
  if ( outline ) {
    const field = cachedField(outline);
    loops = field ? fieldContours(field, level) : [];
  } else {
    // The plain look: a circle
    const n = 32;
    loops = [Array.from({length: n}, (_, i) => {
      const a = (Math.PI * 2 * i) / n;
      return {x: Math.cos(a) * level, y: Math.sin(a) * level};
    })];
  }
  return loops.map(loop => loop.map(p => toWorld(f, p)));
}

/* -------------------------------------------- */
/*  Moving the centre, not the shape            */
/* -------------------------------------------- */

/** The update that gives a particle a new square (centre and half size) and outline. */
function squareUpdate(doc, f, centre, half, outline) {
  const size = (half * 2) / f.grid;
  // (Foundry's size for it: on hex grids rows and columns overlap)
  const box = (typeof doc.getSize === "function") ? doc.getSize({width: size, height: size}) : {width: half * 2, height: half * 2};
  return {x: centre.x - (box.width / 2), y: centre.y - (box.height / 2), width: size, height: size, outline};
}

/**
 * Move a particle's centre to a point on the map and keep its shape where it is: the outline shifts the other way in
 * the square, which grows if the shape would no longer fit. (`data`: the token's place and size, if not its own yet.)
 * @returns {{x, y, width, height, outline}}   The token's new place and size, and the preset's new outline
 */
export function pivotUpdate(doc, point, {preset=presetOf(doc), data}={}) {
  const f = frameOf(doc, data ?? {});
  const o = outlineOf(preset);
  const curve = outlinePoints(o, 12).map(p => toWorld(f, p));
  const sx = Math.abs(f.hx / f.half) || 1;
  const sy = Math.abs(f.hy / f.half) || 1;
  let half = f.half;
  for ( const w of curve ) {
    const dx = w.x - point.x;
    const dy = w.y - point.y;
    const lx = (dx * f.cos) + (dy * f.sin);
    const ly = (-dx * f.sin) + (dy * f.cos);
    half = Math.max(half, Math.abs(lx) / (KEEP_IN * sx), Math.abs(ly) / (KEEP_IN * sy));
  }
  const g = {...f, c: {x: point.x, y: point.y}, half, hx: half * Math.sign(f.hx || 1) * sx, hy: half * Math.sign(f.hy || 1) * sy};
  const nodes = o.nodes.map(n => ({...toLocal(g, toWorld(f, n)), smooth: n.smooth}));
  return squareUpdate(doc, f, point, half, normalizeOutline({nodes}));
}

/**
 * Centre a particle on its shape and fit its square round it (the shape stays where it is on the map).
 * @returns {{x, y, width, height, outline}|null}   null: it is centred already
 */
export function centreUpdate(doc, {preset=presetOf(doc), data}={}) {
  const outline = normalizeOutline(preset?.outline);
  if ( !outline ) return null;
  const fit = fitOutline(outline);
  if ( (Math.hypot(fit.centre.x, fit.centre.y) < 0.005) && (Math.abs(fit.scale - 1) < 0.01) ) return null;
  const f = frameOf(doc, data ?? {});
  return squareUpdate(doc, f, toWorld(f, fit.centre), f.half / fit.scale, fit.outline);
}
