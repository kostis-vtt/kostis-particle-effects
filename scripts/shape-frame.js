// Where a particle's shape is on the map: its image square (centre, half sizes, turn), its outline in scene
// coordinates, points spread over it (is any of it in view?), the edge an obstacle follows, and how to move the token's
// centre without moving the shape.

import {FLAG_PARTICLE, MODULE_ID} from "./const.js";
import {fieldContours, fitOutline, insidePoints, normalizeOutline, outlineKey, outlinePoints, outlineShape, shapeField} from "./outline.js";
import {normalizePreset} from "./presets.js";

/** How far inside its square a shape is kept when the centre moves (its points stay clear of the square's edge). */
const KEEP_IN = 0.98;

/** A particle's preset (normalized), or null for other tokens. */
export function presetOf(doc) {
  const p = doc?.getFlag?.(MODULE_ID, FLAG_PARTICLE)?.preset;
  return p ? normalizePreset(p) : null;
}

/** The outline a look is drawn in: its own, or the plain circle (as big as the plain look). */
export function outlineOf(preset) {
  return normalizeOutline(preset?.outline) ?? outlineShape("circle");
}

/**
 * The particle's image square on the map. `data` overrides the document's position and size (a planned change).
 * @returns {{c: {x: number, y: number}, half: number, hx: number, hy: number, cos: number, sin: number, grid: number}}
 */
export function frameOf(doc, data={}) {
  const grid = doc.parent?.dimensions?.size ?? canvas?.dimensions?.size ?? 100;
  const x = data.x ?? doc.x;
  const y = data.y ?? doc.y;
  const width = data.width ?? doc.width;
  const height = data.height ?? doc.height;
  const half = (Math.min(width, height) * grid) / 2;
  const lock = data.lockRotation ?? doc.lockRotation;
  const angle = lock ? 0 : (((data.rotation ?? doc.rotation ?? 0) * Math.PI) / 180);
  return {c: {x: x + ((width * grid) / 2), y: y + ((height * grid) / 2)}, half, grid,
    hx: half * (doc.texture?.scaleX || 1), hy: half * (doc.texture?.scaleY || 1), cos: Math.cos(angle), sin: Math.sin(angle)};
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

/** The particle's outline on the map (closed; the first point is not repeated). */
export function shapePolygon(doc, {data, preset=presetOf(doc), perSegment=8}={}) {
  const f = frameOf(doc, data);
  return outlinePoints(outlineOf(preset), perSegment).map(p => toWorld(f, p));
}

/**
 * Points spread over a particle's shape (inside it and along its edge), to ask whether any of it can be seen.
 * @returns {{x: number, y: number}[]}
 */
export function shapeSamplePoints(doc, {data, preset=presetOf(doc)}={}) {
  const f = frameOf(doc, data);
  const pts = outlinePoints(outlineOf(preset), 6);
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  const out = [];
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
  return out.map(p => toWorld(f, p));
}

/**
 * Where an obstacle's walls go: round the solid part of the look (the edge of its body, at its size), as closed loops
 * on the map.
 * @returns {{x: number, y: number}[][]}
 */
export function obstacleLoops(doc, {data, preset=presetOf(doc)}={}) {
  if ( !preset ) return [];
  return shapeLoops(doc, Math.min(1, Math.max(0.3, preset.look.size)), {data, preset});
}

/** Fields of outlines worked out lately (an obstacle that moves keeps its shape). */
const fields = new Map();

function fieldOf(outline) {
  const key = outlineKey(outline);
  if ( fields.has(key) ) {
    const f = fields.get(key);
    fields.delete(key);
    fields.set(key, f);
    return f;
  }
  const f = shapeField(outline);
  fields.set(key, f);
  if ( fields.size > 24 ) fields.delete(fields.keys().next().value);
  return f;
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
    const field = fieldOf(outline);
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
function squareUpdate(f, centre, half, outline) {
  const size = (half * 2) / f.grid;
  return {x: centre.x - half, y: centre.y - half, width: size, height: size, outline};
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
  return squareUpdate(f, point, half, normalizeOutline({nodes}));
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
  return squareUpdate(f, toWorld(f, fit.centre), f.half / fit.scale, fit.outline);
}
