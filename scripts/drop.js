// Dragging from the studio onto the map: a particle is placed where it lands; an emitter is attached to the token it
// lands on (or placed there); an effect is cast from the selected token at the token it lands on (or at that spot);
// a wall style goes onto the wall it lands on and every wall joined to it (a whole room), or onto the selected walls.
// The studio stays open.

import {MODULE_ID} from "./const.js";
import {Library} from "./library.js";
import {Walls} from "./walls-api.js";
import {selectedTokens, tokenAt} from "./selection.js";
import {onThisLevel} from "./levels.js";
import {pointOf} from "./tools.js";

/** What the studio's cards carry when dragged. */
export const DRAG_TYPE = "KpeItem";

const api = () => game.modules.get(MODULE_ID).api;

/** The drag data of a studio card: the item (as it is being edited, if it is the one open and changed). */
export function dragData(tab, id, draft=null) {
  return {type: DRAG_TYPE, tab, id, ...(draft ? {data: foundry.utils.deepClone(draft)} : {})};
}

/** The topmost visible token at a point (the smallest, when several overlap), not counting `skip`. */
const docAt = (p, skip=null) => tokenAt(p, t => t.document !== skip)?.document ?? null;

const distToWall = (p, c) => {
  const ex = c[2] - c[0];
  const ey = c[3] - c[1];
  const L2 = (ex * ex) + (ey * ey);
  const t = L2 > 0 ? Math.max(0, Math.min(1, (((p.x - c[0]) * ex) + ((p.y - c[1]) * ey)) / L2)) : 0;
  return Math.hypot(p.x - (c[0] + (ex * t)), p.y - (c[1] + (ey * t)));
};

/** The wall nearest to a point (within reach), or null. */
export function wallAt(scene, p, reach) {
  let best = null;
  let bestD = reach;
  for ( const w of scene?.walls ?? [] ) {
    // (Walls that belong to particles and effect-wall paths aren't for decorating; nor walls on other levels)
    if ( w.getFlag(MODULE_ID, "obstacle") || w.getFlag(MODULE_ID, "effectWall") || !onThisLevel(w) ) continue;
    const d = distToWall(p, w.c);
    if ( d <= bestD ) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

/**
 * The walls a wall style dropped on a wall goes onto: the selected walls if that one is among them; a door on its
 * own; else the wall and every wall joined to it end to end (a room, a run of walls), doors left out.
 */
export function wallsForDrop(scene, wall) {
  const picked = (canvas.walls?.controlled ?? []).map(w => w.document);
  if ( picked.includes(wall) ) return picked;
  if ( wall.door > 0 ) return [wall];
  const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
  const candidates = scene.walls.filter(w => !(w.door > 0) && !w.getFlag(MODULE_ID, "obstacle") && !w.getFlag(MODULE_ID, "effectWall")
    && onThisLevel(w));
  const byEnd = new Map();
  for ( const w of candidates ) {
    for ( const k of [key(w.c[0], w.c[1]), key(w.c[2], w.c[3])] ) byEnd.set(k, [...(byEnd.get(k) ?? []), w]);
  }
  const found = new Set([wall]);
  const queue = [wall];
  while ( queue.length ) {
    const w = queue.shift();
    for ( const k of [key(w.c[0], w.c[1]), key(w.c[2], w.c[3])] ) {
      for ( const n of byEnd.get(k) ?? [] ) {
        if ( found.has(n) ) continue;
        found.add(n);
        queue.push(n);
      }
    }
  }
  return [...found];
}

/** Something from the studio was dropped on the map. */
export async function dropItem(data, p, event) {
  const scene = canvas.scene;
  if ( !scene ) return;
  const item = data.data ?? Library.get(data.tab, data.id);
  if ( !item ) return;
  // (Like the tools: the middle of a square when the snap switch is on, Shift for the opposite)
  const at = pointOf(event, p);
  switch ( data.tab ) {
    case "particles": return api().spawn(item, at);
    case "emitters": {
      const token = docAt(p);
      if ( token ) return api().addEmitter([token], item);
      if ( item.oneShot ) return api().burst(item, p);
      if ( !game.user.isGM ) return ui.notifications.warn("KPE.Warn.DropEmitterOnToken", {localize: true});
      return api().placeEmitter(at, item);
    }
    case "effects": {
      if ( item.spawnAt === "point" ) return api().cast(item, {point: at});
      const caster = selectedTokens()[0]?.document ?? null;
      const target = docAt(p, caster);
      return api().cast(item, {caster, ...(target ? {targets: [target]} : {})});
    }
    case "walls": {
      if ( !game.user.isGM ) return ui.notifications.warn("KPE.Warn.WallsGMOnly", {localize: true});
      const wall = wallAt(scene, p, 24 / (canvas.stage?.scale?.x || 1));
      if ( !wall ) return ui.notifications.warn("KPE.Warn.DropOnWall", {localize: true});
      return Walls.apply(item, wallsForDrop(scene, wall));
    }
  }
}

/** The dropCanvasData hook: studio cards are ours (the rest is Foundry's). */
export function onDropCanvasData(_canvas, data, event) {
  if ( data?.type !== DRAG_TYPE ) return;
  dropItem(data, {x: data.x, y: data.y}, event).catch(err => console.error(`${MODULE_ID} | drop`, err));
  return false;
}
