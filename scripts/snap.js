// Snapping points drawn on the map (collision lines, outline points, a particle's centre, walls drawn as shapes): to
// the ends of walls (doors' edges included) and to the grid's corners, centres and side middles, when one is close.
// It is on unless switched off in the tool's guide; Shift does the opposite of the switch while held.

import {onThisLevel} from "./levels.js";
import {MODULE_ID} from "./const.js";

export const SETTING_SNAP = "snap";

/** How close (screen pixels) a point must be to something to snap to it. */
const REACH = 12;

const M = () => CONST.GRID_SNAPPING_MODES ?? {CENTER: 0x1, EDGE_MIDPOINT: 0x2, VERTEX: 0xF0};

/** Is snapping on (the guide's switch)? */
export function snapOn() {
  try {
    return game.settings.get(MODULE_ID, SETTING_SNAP) !== false;
  } catch(err) {
    return true;
  }
}

export function setSnap(on) {
  return game.settings.set(MODULE_ID, SETTING_SNAP, !!on);
}

/** The guide's switch for it. */
export function snapOption() {
  return {label: "Snap to walls and the grid", checked: snapOn(), onChange: on => setSnap(on),
    hint: "Points jump to the nearest wall end, door edge or grid point when close to one. Hold Shift to do the opposite for a moment."};
}

/**
 * A point, snapped when something is close.
 * @param {{x: number, y: number}} p
 * @param {object} [options]
 * @param {Event} [options.event]           Shift held: the opposite of the switch
 * @param {(wall: WallDocument) => boolean} [options.skip]   Walls not to snap to (a particle's own collision walls)
 * @param {boolean} [options.walls=true]
 * @param {boolean} [options.grid=true]
 * @returns {{x: number, y: number, snapped: "wall"|"grid"|null}}
 */
export function snapPoint(p, {event, skip, walls=true, grid=true}={}) {
  const on = snapOn() !== !!event?.shiftKey;
  if ( !on || !canvas?.ready ) return {x: p.x, y: p.y, snapped: null};
  const reach = REACH / (canvas.stage?.scale?.x || 1);
  // Wall ends and door edges first: a collision line should meet a wall exactly
  if ( walls ) {
    let best = null;
    let bestD = reach;
    for ( const w of canvas.scene?.walls ?? [] ) {
      // (Only walls on the level being viewed)
      if ( skip?.(w) || !onThisLevel(w) ) continue;
      const c = w.c;
      for ( const [x, y] of [[c[0], c[1]], [c[2], c[3]]] ) {
        const d = Math.hypot(x - p.x, y - p.y);
        if ( d <= bestD ) {
          bestD = d;
          best = {x, y};
        }
      }
    }
    if ( best ) return {...best, snapped: "wall"};
  }
  if ( grid && canvas.grid && !canvas.grid.isGridless && canvas.grid.getSnappedPoint ) {
    const m = M();
    const q = canvas.grid.getSnappedPoint({x: p.x, y: p.y}, {mode: m.CENTER | m.EDGE_MIDPOINT | m.VERTEX});
    if ( q && (Math.hypot(q.x - p.x, q.y - p.y) <= reach) ) return {x: q.x, y: q.y, snapped: "grid"};
  }
  return {x: p.x, y: p.y, snapped: null};
}

/** Draw where a point snapped to (a small ring on the map). */
export function drawSnapMark(g, point) {
  if ( !point?.snapped ) return;
  const s = 1 / (canvas.stage?.scale?.x || 1);
  g.lineStyle(2 * s, point.snapped === "wall" ? 0xff4d6d : 0x4dd2ff, 1);
  g.drawCircle(point.x, point.y, 8 * s);
}
