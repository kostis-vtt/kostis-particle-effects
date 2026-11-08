// Outlines: the shape a particle is molded into. An outline is a closed loop of nodes in the particle's own square
// (-1..1 on each axis, y down like the image), each node a sharp corner or a smooth curve. Any shape will do (arches,
// crescents, stars): the shader reads it as a distance field, how deep inside the outline each point is, so every look
// (rings, glows, rune bands, shields) follows the outline's edges. Pure functions: the studio, the manager and the map
// tool all edit outlines through these.

/** Fewest and most nodes an outline may have. */
export const OUTLINE_NODES = {min: 3, max: 48};

/** The distance field covers the particle's square in this many texels a side. */
export const FIELD_SIZE = 64;

/** The field holds the look's radius at each point as a 16-bit fraction of this (beyond it, the look is long gone). */
export const FIELD_MAX = 2;

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = v => Math.round(v * 10000) / 10000;
const node = (x, y, smooth=0) => ({x: round(clamp(x, -1, 1)), y: round(clamp(y, -1, 1)), smooth: round(clamp(smooth, 0, 1))});

/** A clean outline, or null (a plain circle) when there is none or it is unusable. */
export function normalizeOutline(o) {
  if ( !o || !Array.isArray(o.nodes) ) return null;
  const nodes = o.nodes.slice(0, OUTLINE_NODES.max)
    .filter(n => n && Number.isFinite(Number(n.x)) && Number.isFinite(Number(n.y)))
    .map(n => node(Number(n.x), Number(n.y), num(n.smooth, 0)));
  return nodes.length >= OUTLINE_NODES.min ? {nodes} : null;
}

/** A short stable text for an outline ("" for none). */
export function outlineKey(o) {
  return o?.nodes ? o.nodes.map(n => `${n.x},${n.y},${n.smooth}`).join(";") : "";
}

/* -------------------------------------------- */
/*  Shapes to start from                        */
/* -------------------------------------------- */

const ring = (count, radius, {start=-Math.PI / 2, smooth=0, rx=radius, ry=radius}={}) => Array.from({length: count}, (_, i) => {
  const a = start + ((Math.PI * 2 * i) / count);
  return node(Math.cos(a) * rx, Math.sin(a) * ry, smooth);
});

/** Points along an arc of a circle (angles in degrees, y down), the two ends sharp and the rest round. */
const arc = (cx, cy, r, from, to, count, {ends=true}={}) => Array.from({length: count}, (_, i) => {
  const a = ((from + (((to - from) * i) / (count - 1))) * Math.PI) / 180;
  const end = (i === 0) || (i === count - 1);
  return {x: cx + (Math.cos(a) * r), y: cy + (Math.sin(a) * r), smooth: end && ends ? 0 : 1};
});

/** A list of points moved so their box is centred in the square. */
function centred(points) {
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return points.map(p => node(p.x - cx, p.y - cy, p.smooth));
}

/** Seeded random numbers (the same blob for the same seed). */
function rng(seed) {
  let s = (Math.abs(Math.round(seed)) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Outlines to start molding from. */
export const OUTLINE_SHAPES = {
  // (Molding starts from this circle: as big as the plain look, its points just inside the square)
  circle: {label: "Circle", make: () => ring(8, 0.97, {smooth: 1})},
  oval: {label: "Oval", make: () => ring(8, 0.95, {smooth: 1, ry: 0.6})},
  square: {label: "Square", make: () => [node(-0.9, -0.9), node(0.9, -0.9), node(0.9, 0.9), node(-0.9, 0.9)]},
  wide: {label: "Wide rectangle", make: () => [node(-0.95, -0.55), node(0.95, -0.55), node(0.95, 0.55), node(-0.95, 0.55)]},
  diamond: {label: "Diamond", make: () => ring(4, 0.96)},
  triangle: {label: "Triangle", make: () => ring(3, 0.96)},
  hexagon: {label: "Hexagon", make: () => ring(6, 0.95, {start: 0})},
  octagon: {label: "Octagon", make: () => ring(8, 0.95, {start: Math.PI / 8})},
  star: {label: "Star", make: () => Array.from({length: 10}, (_, i) => {
    const a = (-Math.PI / 2) + ((Math.PI * i) / 5);
    const r = i % 2 ? 0.42 : 0.96;
    return node(Math.cos(a) * r, Math.sin(a) * r);
  })},
  heart: {label: "Heart", make: () => [node(0, -0.4), node(0.45, -0.86, 1), node(0.9, -0.4, 1), node(0.55, 0.32, 1), node(0, 0.92),
    node(-0.55, 0.32, 1), node(-0.9, -0.4, 1), node(-0.45, -0.86, 1)]},
  drop: {label: "Drop", make: () => [node(0, -0.96), node(0.55, 0.05, 1), node(0.5, 0.62, 1), node(0, 0.9, 1), node(-0.5, 0.62, 1),
    node(-0.55, 0.05, 1)]},
  shield: {label: "Shield", make: () => [node(-0.85, -0.85), node(0.85, -0.85), node(0.8, 0.05, 1), node(0, 0.95), node(-0.8, 0.05, 1)]},
  arch: {label: "Arch (doorway)", make: () => [node(-0.7, 0.95), node(0.7, 0.95), node(0.7, -0.15, 1), node(0.5, -0.75, 1), node(0, -0.95, 1),
    node(-0.5, -0.75, 1), node(-0.7, -0.15, 1)]},
  half: {label: "Half circle", make: () => centred(arc(0, 0, 0.96, 180, 360, 7))},
  band: {label: "Arch band (a ring cut in half)", make: () => centred([...arc(0, 0, 0.96, 180, 360, 7), ...arc(0, 0, 0.56, 360, 180, 7)])},
  crescent: {label: "Crescent", make: () => centred([...arc(0, 0, 0.96, 54.9, 305.1, 9),
    ...arc(0.4, 0, 0.8, -79, -281, 7, {ends: false}).slice(1, -1)])},
  blob:{label: "Random blob", make: ({seed=Date.now()}={}) => {
    const r = rng(seed);
    const n = 6 + Math.floor(r() * 3);
    return Array.from({length: n}, (_, i) => {
      const a = (-Math.PI / 2) + ((Math.PI * 2 * (i + ((r() - 0.5) * 0.4))) / n);
      const d = 0.6 + (r() * 0.36);
      return node(Math.cos(a) * d, Math.sin(a) * d, 1);
    });
  }}
};

/** A new outline of one of the shapes above. */
export function outlineShape(name, options) {
  const s = OUTLINE_SHAPES[name] ?? OUTLINE_SHAPES.circle;
  return {nodes: s.make(options)};
}

/* -------------------------------------------- */
/*  The curve                                   */
/* -------------------------------------------- */

/** Catmull-Rom tangent of node i, scaled by its smoothness (a sharp corner has none). */
function tangent(nodes, i) {
  const n = nodes.length;
  const a = nodes[(i + n - 1) % n];
  const b = nodes[(i + 1) % n];
  const k = 0.5 * nodes[i].smooth;
  return {x: (b.x - a.x) * k, y: (b.y - a.y) * k};
}

/** The point at t (0..1) of the curve from node i to the next. */
export function segmentPoint(o, i, t) {
  const nodes = o.nodes;
  const n = nodes.length;
  const p0 = nodes[i];
  const p1 = nodes[(i + 1) % n];
  const m0 = tangent(nodes, i);
  const m1 = tangent(nodes, (i + 1) % n);
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = (2 * t3) - (3 * t2) + 1;
  const h10 = t3 - (2 * t2) + t;
  const h01 = (-2 * t3) + (3 * t2);
  const h11 = t3 - t2;
  return {x: (h00 * p0.x) + (h10 * m0.x) + (h01 * p1.x) + (h11 * m1.x), y: (h00 * p0.y) + (h10 * m0.y) + (h01 * p1.y) + (h11 * m1.y)};
}

/** The closed curve as points (the last one joins the first; it is not repeated). */
export function outlinePoints(o, perSegment=24) {
  const out = [];
  for ( let i = 0; i < o.nodes.length; i++ ) {
    for ( let k = 0; k < perSegment; k++ ) out.push(segmentPoint(o, i, k / perSegment));
  }
  return out;
}

/** Is a point inside a closed list of points (even-odd, so a loop crossing itself still works)? */
export function insidePoints(points, p) {
  let hit = false;
  for ( let i = 0, j = points.length - 1; i < points.length; j = i++ ) {
    const a = points[i];
    const b = points[j];
    if ( ((a.y > p.y) !== (b.y > p.y)) && (p.x < (((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) + a.x) ) hit = !hit;
  }
  return hit;
}

const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - (2 * t));
};

/** One pass of a 3×3 [1 2 1] blur over a square grid (its edge texels keep their neighbours inside the grid). */
function blur(src, size) {
  const out = new Float32Array(src.length);
  const at = (i, j) => src[(clamp(j, 0, size - 1) * size) + clamp(i, 0, size - 1)];
  for ( let j = 0; j < size; j++ ) {
    for ( let i = 0; i < size; i++ ) {
      out[(j * size) + i] = ((4 * at(i, j)) + (2 * (at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1)))
        + at(i - 1, j - 1) + at(i + 1, j - 1) + at(i - 1, j + 1) + at(i + 1, j + 1)) / 16;
    }
  }
  return out;
}

/** How far a point is inside a closed list of points (negative outside). */
function signedDepth(pts, px, py) {
  let best = Infinity;
  let hit = false;
  const n = pts.length;
  for ( let k = 0, j = n - 1; k < n; j = k++ ) {
    const a = pts[j];
    const b = pts[k];
    if ( ((a.y > py) !== (b.y > py)) && (px < (((b.x - a.x) * (py - a.y)) / (b.y - a.y)) + a.x) ) hit = !hit;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const L2 = (ex * ex) + (ey * ey);
    const t = L2 > 0 ? clamp((((px - a.x) * ex) + ((py - a.y) * ey)) / L2, 0, 1) : 0;
    const dx = px - (a.x + (ex * t));
    const dy = py - (a.y + (ey * t));
    const d2 = (dx * dx) + (dy * dy);
    if ( d2 < best ) best = d2;
  }
  const d = Math.sqrt(best);
  return hit ? d : -d;
}

/**
 * The outline as a distance field over the box round it (a little bigger, so the field's edge is outside the shape
 * and the shape gets every texel however small it is in its square): at each texel (row by row from the top), the
 * radius the look sees there: 0 at the outline's deepest point, 1 on the outline, more outside. Also the point the
 * look is drawn round (its angles are measured from there, never from the token's centre, so moving the centre doesn't
 * change the look) and how deep the deepest point is (in the square's units).
 * @returns {{size: number, field: Float32Array, box: {x0, y0, x1, y1}, centre: {x: number, y: number}, depth: number}|null}
 *   null: no inside
 */
export function shapeField(o, size=FIELD_SIZE) {
  if ( !o?.nodes ) return null;
  const pts = outlinePoints(o, 12);
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => p.y);
  const bx0 = Math.min(...xs);
  const by0 = Math.min(...ys);
  const bx1 = Math.max(...xs);
  const by1 = Math.max(...ys);
  const margin = (Math.max(bx1 - bx0, by1 - by0) * 0.08) + 0.02;
  const box = {x0: bx0 - margin, y0: by0 - margin, x1: bx1 + margin, y1: by1 + margin};
  const raw = new Float32Array(size * size);
  let depth = 0;
  let pole = null;
  for ( let j = 0; j < size; j++ ) {
    const py = box.y0 + (((j + 0.5) / size) * (box.y1 - box.y0));
    for ( let i = 0; i < size; i++ ) {
      const px = box.x0 + (((i + 0.5) / size) * (box.x1 - box.x0));
      const s = signedDepth(pts, px, py);
      raw[(j * size) + i] = s;
      if ( s > depth ) {
        depth = s;
        pole = {x: px, y: py};
      }
    }
  }
  if ( !pole ) return null;
  // The middle of the shape: its box's centre if that is (about) its deepest point or lies outside it (under an
  // arch), else the deepest point (a drop, a heart)
  const mid = {x: (bx0 + bx1) / 2, y: (by0 + by1) / 2};
  const atMid = signedDepth(pts, mid.x, mid.y);
  let centre = pole;
  if ( atMid < 0 ) centre = mid;
  else if ( atMid >= depth * 0.97 ) {
    centre = mid;
    depth = Math.max(depth, atMid);
  }
  const exact = new Float32Array(size * size);
  for ( let k = 0; k < raw.length; k++ ) exact[k] = 1 - (raw[k] / depth);
  // Deep inside, soften the ridges where the depths from two edges meet (a crease in the look otherwise); near the
  // outline the field stays exact, so the shape keeps its edges
  let soft = exact;
  for ( let pass = 0; pass < 3; pass++ ) soft = blur(soft, size);
  const field = new Float32Array(size * size);
  let low = Infinity;
  for ( let k = 0; k < exact.length; k++ ) {
    const w = smoothstep(0.55, 0.85, exact[k]);
    field[k] = (soft[k] * (1 - w)) + (exact[k] * w);
    low = Math.min(low, field[k]);
  }
  // Softening lifts the deepest point off 0: stretch the inside back so it is 0 again (the outline stays at 1)
  if ( (low > 0) && (low < 0.5) ) {
    for ( let k = 0; k < field.length; k++ ) if ( field[k] < 1 ) field[k] = (field[k] - low) / (1 - low);
  }
  return {size, field, box, centre: {x: round(centre.x), y: round(centre.y)}, depth};
}

/** The field as texture data: 16 bits a texel in red (high byte) and green (low byte). */
export function encodeField(f, data=new Uint8Array(f.size * f.size * 4)) {
  for ( let k = 0; k < f.field.length; k++ ) {
    const v = Math.round((clamp(f.field[k], 0, FIELD_MAX) / FIELD_MAX) * 65535);
    data[k * 4] = v >> 8;
    data[(k * 4) + 1] = v & 255;
    data[(k * 4) + 2] = 0;
    data[(k * 4) + 3] = 255;
  }
  return data;
}

/** One texel back from texture data (what the shader reads). */
export function decodeField(data, k) {
  return (((data[k * 4] * 256) + data[(k * 4) + 1]) / 65535) * FIELD_MAX;
}

/** The field at any point of the square, between its four nearest texels (as the shader reads it). */
export function fieldAt(f, x, y) {
  const N = f.size;
  const u = clamp((((x - f.box.x0) / (f.box.x1 - f.box.x0)) * N) - 0.5, 0, N - 1);
  const v = clamp((((y - f.box.y0) / (f.box.y1 - f.box.y0)) * N) - 0.5, 0, N - 1);
  const i0 = Math.floor(u);
  const j0 = Math.floor(v);
  const i1 = Math.min(i0 + 1, N - 1);
  const j1 = Math.min(j0 + 1, N - 1);
  const fu = u - i0;
  const fv = v - j0;
  const at = (i, j) => f.field[(j * N) + i];
  const top = at(i0, j0) + ((at(i1, j0) - at(i0, j0)) * fu);
  const bottom = at(i0, j1) + ((at(i1, j1) - at(i0, j1)) * fu);
  return top + ((bottom - top) * fv);
}

/**
 * Where the field crosses a level (1 is the outline itself, less lies inside it): closed loops of points in the
 * particle's square, by marching squares over the texel centres (past the square's edge counts as outside, so every
 * loop closes). An ambiguous cell joins its insides when its middle is inside.
 * @returns {{x: number, y: number}[][]}
 */
export function fieldContours(f, level) {
  const N = f.size;
  const val = (i, j) => ((i < 0) || (j < 0) || (i >= N) || (j >= N) ? FIELD_MAX * 2 : f.field[(j * N) + i]);
  const posX = i => f.box.x0 + (((i + 0.5) / N) * (f.box.x1 - f.box.x0));
  const posY = j => f.box.y0 + (((j + 0.5) / N) * (f.box.y1 - f.box.y0));
  // A crossing on the edge between two texels, keyed by that edge
  const crossing = (i0, j0, i1, j1) => {
    const a = val(i0, j0);
    const b = val(i1, j1);
    const t = Math.abs(b - a) > 1e-9 ? clamp((level - a) / (b - a), 0, 1) : 0.5;
    return {key: `${i0},${j0},${i1},${j1}`, x: posX(i0) + ((posX(i1) - posX(i0)) * t), y: posY(j0) + ((posY(j1) - posY(j0)) * t)};
  };
  const next = new Map();
  for ( let j = -1; j < N; j++ ) {
    for ( let i = -1; i < N; i++ ) {
      // The cell's corners clockwise on screen (y down), and which of them are inside
      const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const inside = corners.map(([a, b]) => val(a, b) < level);
      if ( inside.every(Boolean) || !inside.some(Boolean) ) continue;
      const marks = [];
      for ( let e = 0; e < 4; e++ ) {
        const a = corners[e];
        const b = corners[(e + 1) % 4];
        if ( inside[e] === inside[(e + 1) % 4] ) continue;
        // (Keys name an edge the same way from both cells it belongs to)
        const [p, q] = (a[1] < b[1]) || ((a[1] === b[1]) && (a[0] < b[0])) ? [a, b] : [b, a];
        marks.push({...crossing(p[0], p[1], q[0], q[1]), exit: inside[e]});
      }
      // Each exit (inside to outside, going round the cell) joins an entry: the one that opened its own inside run, or
      // in a cell with two inside corners facing each other and an inside middle, the next one along
      const mid = (corners.reduce((sum, [a, b]) => sum + val(a, b), 0) / 4) < level;
      const joined = (marks.length === 4) && mid;
      for ( let k = 0; k < marks.length; k++ ) {
        if ( !marks[k].exit ) continue;
        const to = joined ? marks[(k + 1) % marks.length] : marks[(k + marks.length - 1) % marks.length];
        next.set(marks[k].key, {from: marks[k], to});
      }
    }
  }
  const loops = [];
  while ( next.size ) {
    const [startKey] = next.keys();
    const loop = [];
    let key = startKey;
    while ( next.has(key) ) {
      const seg = next.get(key);
      next.delete(key);
      loop.push({x: seg.from.x, y: seg.from.y});
      key = seg.to.key;
    }
    if ( loop.length >= 3 ) loops.push(loop);
  }
  return loops;
}

/* -------------------------------------------- */
/*  The shape's place in its square             */
/* -------------------------------------------- */

/** The box round the outline's curve: {x0, y0, x1, y1}. */
export function outlineBounds(o) {
  const pts = outlinePoints(o, 12);
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => p.y);
  return {x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys)};
}

/**
 * The outline centred in its square and grown or shrunk to fill it (its longer side to `margin` of the square). Also
 * where its middle was and how much it was scaled, so a token can be moved and resized to keep the shape in place.
 * @returns {{outline: object, centre: {x: number, y: number}, scale: number}}
 */
export function fitOutline(o, margin=0.96) {
  const b = outlineBounds(o);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const half = Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2;
  const k = half > 1e-6 ? margin / half : 1;
  return {outline: {nodes: o.nodes.map(n => node((n.x - cx) * k, (n.y - cy) * k, n.smooth))}, centre: {x: cx, y: cy}, scale: k};
}

/* -------------------------------------------- */
/*  Editing                                     */
/* -------------------------------------------- */

const copy = o => ({nodes: o.nodes.map(n => ({...n}))});

/** Move one node (kept inside the particle's square). */
export function moveNode(o, i, x, y) {
  const out = copy(o);
  if ( out.nodes[i] ) out.nodes[i] = node(x, y, out.nodes[i].smooth);
  return out;
}

/** Move every node by the same amount (the whole outline slides; it stays inside the square). */
export function moveOutline(o, dx, dy) {
  const xs = o.nodes.map(n => n.x);
  const ys = o.nodes.map(n => n.y);
  dx = clamp(dx, -1 - Math.min(...xs), 1 - Math.max(...xs));
  dy = clamp(dy, -1 - Math.min(...ys), 1 - Math.max(...ys));
  return {nodes: o.nodes.map(n => node(n.x + dx, n.y + dy, n.smooth))};
}

/** Scale and turn the whole outline about the centre. */
export function transformOutline(o, {scale=1, angle=0}={}) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {nodes: o.nodes.map(n => node(((n.x * c) - (n.y * s)) * scale, ((n.x * s) + (n.y * c)) * scale, n.smooth))};
}

/** Remove a node (an outline keeps at least three). */
export function removeNode(o, i) {
  if ( o.nodes.length <= OUTLINE_NODES.min ) return o;
  const out = copy(o);
  out.nodes.splice(i, 1);
  return out;
}

/** Turn a node from a smooth curve into a sharp corner, or back. */
export function toggleCorner(o, i) {
  const out = copy(o);
  if ( out.nodes[i] ) out.nodes[i].smooth = out.nodes[i].smooth > 0.5 ? 0 : 1;
  return out;
}

/** Every node sharp (a polygon) or every node round. */
export function setSmooth(o, smooth) {
  return {nodes: o.nodes.map(n => node(n.x, n.y, smooth))};
}

/**
 * Add a node on the curve after node `i` at (x, y). On a straight edge it is a sharp corner (pull it out to make a new
 * edge); on a curve it is smooth.
 */
export function insertNode(o, i, x, y) {
  if ( o.nodes.length >= OUTLINE_NODES.max ) return o;
  const out = copy(o);
  const a = out.nodes[i];
  const b = out.nodes[(i + 1) % out.nodes.length];
  const smooth = (a.smooth > 0) || (b.smooth > 0) ? 1 : 0;
  out.nodes.splice(i + 1, 0, node(x, y, smooth));
  return out;
}

/** The node nearest to p, and how far it is. */
export function nearestNode(o, p) {
  let best = {index: -1, distance: Infinity};
  o.nodes.forEach((n, index) => {
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if ( d < best.distance ) best = {index, distance: d};
  });
  return best;
}

/** The point of the curve nearest to p: which segment it is on, where, and how far it is. */
export function nearestOnOutline(o, p, perSegment=32) {
  let best = {segment: -1, x: 0, y: 0, distance: Infinity};
  for ( let i = 0; i < o.nodes.length; i++ ) {
    for ( let k = 0; k <= perSegment; k++ ) {
      const q = segmentPoint(o, i, k / perSegment);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if ( d < best.distance ) best = {segment: i, x: q.x, y: q.y, distance: d};
    }
  }
  return best;
}

/** Ramer–Douglas–Peucker on a closed list of points. */
function simplifyLoop(points, epsilon) {
  if ( points.length < 4 ) return points;
  // Split the loop at its two farthest-apart points so both halves keep their corners
  let far = 1;
  let fd = -1;
  for ( let i = 1; i < points.length; i++ ) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y);
    if ( d > fd ) {
      fd = d;
      far = i;
    }
  }
  const half = (list) => {
    const keep = new Uint8Array(list.length);
    keep[0] = keep[list.length - 1] = 1;
    const stack = [[0, list.length - 1]];
    while ( stack.length ) {
      const [a, b] = stack.pop();
      const A = list[a];
      const B = list[b];
      const ex = B.x - A.x;
      const ey = B.y - A.y;
      const L2 = (ex * ex) + (ey * ey);
      let best = -1;
      let bd = epsilon;
      for ( let i = a + 1; i < b; i++ ) {
        const t = L2 > 0 ? clamp((((list[i].x - A.x) * ex) + ((list[i].y - A.y) * ey)) / L2, 0, 1) : 0;
        const d = Math.hypot(list[i].x - (A.x + (ex * t)), list[i].y - (A.y + (ey * t)));
        if ( d > bd ) {
          bd = d;
          best = i;
        }
      }
      if ( best >= 0 ) {
        keep[best] = 1;
        stack.push([a, best], [best, b]);
      }
    }
    return list.filter((_, i) => keep[i]);
  };
  const first = half(points.slice(0, far + 1));
  const second = half([...points.slice(far), points[0]]);
  return [...first, ...second.slice(1, -1)];
}

/**
 * An outline from a hand-drawn line (closed automatically): simplified to its main points, sharp where the line turns
 * hard and smooth elsewhere. Null when the drawing is too small to be a shape.
 */
export function freehandOutline(points) {
  const pts = points.filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(p => ({x: clamp(p.x, -1, 1), y: clamp(p.y, -1, 1)}));
  if ( pts.length < 3 ) return null;
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => p.y);
  if ( Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 0.1 ) return null;
  let eps = 0.03;
  let simple = simplifyLoop(pts, eps);
  while ( (simple.length > 32) && (eps < 0.5) ) simple = simplifyLoop(pts, eps *= 1.4);
  if ( simple.length < 3 ) return null;
  const n = simple.length;
  const nodes = simple.map((p, i) => {
    const a = simple[(i + n - 1) % n];
    const b = simple[(i + 1) % n];
    const ang = Math.abs(Math.atan2(((p.x - a.x) * (b.y - p.y)) - ((p.y - a.y) * (b.x - p.x)),
      ((p.x - a.x) * (b.x - p.x)) + ((p.y - a.y) * (b.y - p.y))));
    return node(p.x, p.y, ang > 1 ? 0 : 1);
  });
  return normalizeOutline({nodes});
}

/** Make the outline symmetric: its left half, mirrored onto the right. */
export function mirrorOutline(o) {
  const nodes = o.nodes;
  const n = nodes.length;
  const left = i => nodes[i].x <= 0.001;
  // The longest run of left-side nodes, in loop order
  let bestStart = -1;
  let bestLen = 0;
  for ( let s = 0; s < n; s++ ) {
    if ( !left(s) || left((s + n - 1) % n) ) continue;
    let len = 0;
    while ( (len < n) && left((s + len) % n) ) len++;
    if ( len > bestLen ) {
      bestLen = len;
      bestStart = s;
    }
  }
  if ( bestStart < 0 ) return o;
  const run = Array.from({length: bestLen}, (_, k) => nodes[(bestStart + k) % n]);
  // The run's ends sit on the centre line: they are shared, not mirrored
  const inner = run.filter(p => p.x < -0.001);
  const mirrored = inner.slice().reverse().map(p => node(-p.x, p.y, p.smooth));
  const out = normalizeOutline({nodes: [...run, ...mirrored]});
  return out ?? o;
}
