// Collision: lines drawn on a particle that nothing passes through. Each line is open (the front of a force field, one
// side of a doorway) or closed (a ring), in the particle's own square (-1..1, y down, like its outline) so it moves,
// turns and grows with it, and stops movement, sight and light, or both. The active GM makes real walls along them
// (obstacles.js). Pure functions: the studio, the manager and the map tool edit collision through these.

import {fieldContours, normalizeOutline, outlinePoints, outlineShape, shapeField} from "./outline.js";

/** What a line stops. */
export const COLLISION_STOPS = {move: "Movement", sight: "Sight and light", all: "Movement, sight and light"};

/** Most lines a particle has, and most points a line has. */
export const COLLISION_LIMITS = {lines: 12, points: 64};

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = v => Math.round(v * 10000) / 10000;
const point = (x, y) => ({x: round(clamp(x, -1, 1)), y: round(clamp(y, -1, 1))});

/** One clean line, or null when it is too short to be one. */
export function normalizeLine(l) {
  if ( !l || !Array.isArray(l.points) ) return null;
  const points = l.points.filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
    .slice(0, COLLISION_LIMITS.points).map(p => point(num(p.x, 0), num(p.y, 0)));
  // (Two points in the same place are one)
  const kept = points.filter((p, i) => (i === 0) || (Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 1e-4));
  if ( kept.length < 2 ) return null;
  const closed = !!l.closed && (kept.length >= 3);
  return {points: kept, closed, stops: l.stops in COLLISION_STOPS ? l.stops : "move"};
}

/** A particle's collision, cleaned: {lines}, or null when it has none. */
export function normalizeCollision(c) {
  const lines = (Array.isArray(c?.lines) ? c.lines : []).map(normalizeLine).filter(Boolean).slice(0, COLLISION_LIMITS.lines);
  return lines.length ? {lines} : null;
}

/** A short stable text for a collision ("" for none). */
export function collisionKey(c) {
  return c?.lines ? JSON.stringify(c.lines.map(l => [l.points.map(p => [p.x, p.y]), l.closed, l.stops])) : "";
}

/** Does a collision stop movement anywhere? */
export function stopsMovement(c) {
  return !!c?.lines?.some(l => (l.stops === "move") || (l.stops === "all"));
}

/** The segments of a line ([a, b] pairs of points), its closing one included. */
export function lineSegments(line) {
  const out = [];
  const P = line.points;
  for ( let i = 1; i < P.length; i++ ) out.push([P[i - 1], P[i]]);
  if ( line.closed && (P.length >= 3) ) out.push([P.at(-1), P[0]]);
  return out;
}

/* -------------------------------------------- */
/*  Editing (each returns a new collision)      */
/* -------------------------------------------- */

const copy = c => ({lines: (c?.lines ?? []).map(l => ({...l, points: l.points.map(p => ({...p}))}))});
const done = c => normalizeCollision(c);

/** Add a line (from a list of points). */
export function addLine(c, points, {closed=false, stops="move"}={}) {
  const out = copy(c);
  if ( out.lines.length >= COLLISION_LIMITS.lines ) return normalizeCollision(c);
  out.lines.push({points, closed, stops});
  return done(out);
}

export function removeLine(c, li) {
  const out = copy(c);
  out.lines.splice(li, 1);
  return done(out);
}

/** What one line stops. */
export function setStops(c, li, stops) {
  const out = copy(c);
  if ( out.lines[li] && (stops in COLLISION_STOPS) ) out.lines[li].stops = stops;
  return done(out);
}

/** Open a closed line, or close an open one. */
export function toggleClosed(c, li) {
  const out = copy(c);
  if ( out.lines[li] ) out.lines[li].closed = !out.lines[li].closed;
  return done(out);
}

export function movePoint(c, li, pi, x, y) {
  const out = copy(c);
  if ( out.lines[li]?.points[pi] ) out.lines[li].points[pi] = point(x, y);
  return done(out);
}

/** Move a whole line (it stops at the square's edge). */
export function moveLine(c, li, dx, dy) {
  const out = copy(c);
  const l = out.lines[li];
  if ( !l ) return done(out);
  const xs = l.points.map(p => p.x);
  const ys = l.points.map(p => p.y);
  dx = clamp(dx, -1 - Math.min(...xs), 1 - Math.max(...xs));
  dy = clamp(dy, -1 - Math.min(...ys), 1 - Math.max(...ys));
  l.points = l.points.map(p => point(p.x + dx, p.y + dy));
  return done(out);
}

/** Add a point on segment `si` of a line (after its start point). */
export function insertPoint(c, li, si, x, y) {
  const out = copy(c);
  const l = out.lines[li];
  if ( !l || (l.points.length >= COLLISION_LIMITS.points) ) return done(out);
  l.points.splice(si + 1, 0, point(x, y));
  return done(out);
}

/** Remove a point (a line left with one point goes; a ring left with two opens). */
export function removePoint(c, li, pi) {
  const out = copy(c);
  const l = out.lines[li];
  if ( !l ) return done(out);
  l.points.splice(pi, 1);
  if ( l.points.length < 3 ) l.closed = false;
  return done(out);
}

/**
 * Cut a closed line open at a segment (a ring becomes an arc): the segment goes, the rest stays.
 * On an open line, the segment goes and the line becomes two (or one, at an end).
 */
export function cutSegment(c, li, si) {
  const out = copy(c);
  const l = out.lines[li];
  if ( !l ) return done(out);
  const P = l.points;
  if ( l.closed ) {
    // The run from the point after the cut, round to the point before it
    const start = (si + 1) % P.length;
    l.points = Array.from({length: P.length}, (_, k) => P[(start + k) % P.length]);
    l.closed = false;
    return done(out);
  }
  const first = P.slice(0, si + 1);
  const second = P.slice(si + 1);
  out.lines.splice(li, 1, ...[first, second].filter(p => p.length >= 2).map(points => ({...l, points})));
  return done(out);
}

/* -------------------------------------------- */
/*  Finding things                              */
/* -------------------------------------------- */

const distToSegment = (p, a, b) => {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const L2 = (ex * ex) + (ey * ey);
  const t = L2 > 0 ? clamp((((p.x - a.x) * ex) + ((p.y - a.y) * ey)) / L2, 0, 1) : 0;
  const q = {x: a.x + (ex * t), y: a.y + (ey * t)};
  return {distance: Math.hypot(p.x - q.x, p.y - q.y), x: q.x, y: q.y};
};

/** The point of any line nearest to p: {line, point, distance}. */
export function nearestPoint(c, p) {
  let best = {line: -1, point: -1, distance: Infinity};
  (c?.lines ?? []).forEach((l, li) => l.points.forEach((q, pi) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if ( d < best.distance ) best = {line: li, point: pi, distance: d};
  }));
  return best;
}

/** The segment of any line nearest to p: {line, segment, x, y, distance} (x, y: the nearest place on it). */
export function nearestSegment(c, p) {
  let best = {line: -1, segment: -1, x: 0, y: 0, distance: Infinity};
  (c?.lines ?? []).forEach((l, li) => lineSegments(l).forEach(([a, b], si) => {
    const near = distToSegment(p, a, b);
    if ( near.distance < best.distance ) best = {line: li, segment: si, x: near.x, y: near.y, distance: near.distance};
  }));
  return best;
}

/* -------------------------------------------- */
/*  Starting points                             */
/* -------------------------------------------- */

/** Fewer points along a closed loop (every `step`-th, at most `max`). */
function thin(loop, max) {
  const step = Math.max(1, Math.ceil(loop.length / max));
  return loop.filter((_, i) => i % step === 0);
}

/**
 * A closed line round a particle's body (the edge of its look at its size; for a molded one, inside its outline the
 * same way), to keep whole or cut down to the part that should stop things.
 * @param {object} preset    A normalized particle preset
 */
export function edgeLine(preset, {stops="move"}={}) {
  const level = Math.min(1, Math.max(0.3, preset.look.size));
  const outline = normalizeOutline(preset.outline);
  let loop;
  if ( outline ) {
    const field = shapeField(outline);
    const loops = field ? fieldContours(field, level) : [];
    loop = loops.sort((a, b) => b.length - a.length)[0];
  }
  if ( !loop ) {
    loop = Array.from({length: 24}, (_, i) => {
      const a = (-Math.PI / 2) + ((Math.PI * 2 * i) / 24);
      return {x: Math.cos(a) * level, y: Math.sin(a) * level};
    });
  }
  return normalizeLine({points: thin(loop, 32), closed: true, stops});
}

/** The particle's outline itself (where its look ends), as a closed line. */
export function outlineLine(preset, {stops="move"}={}) {
  const outline = normalizeOutline(preset.outline) ?? outlineShape("circle");
  return normalizeLine({points: thin(outlinePoints(outline, 4), 32), closed: true, stops});
}
