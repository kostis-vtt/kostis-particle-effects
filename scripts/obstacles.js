// Particles as obstacles: real Foundry walls along the collision lines drawn on a particle (collision.js), each line
// stopping movement, sight and light, or both. The active GM keeps them in step on every scene: they move, turn and
// grow with the particle and go with it. Sight and light pass one of its walls but not two: players see into a ring
// of them (and the particle's own light gets out) but not through it. The walls carry the flag
// `obstacle: {token, key, sig, count}`.

import {FLAG_PARTICLE, HUB_ID, MODULE_ID, NO_HISTORY} from "./const.js";
import {normalizePreset} from "./presets.js";
import {frameOf, toWorld} from "./shape-frame.js";
import {collisionKey, lineSegments} from "./collision.js";
import {sensesFor} from "./effect-walls.js";

export const FLAG_OBSTACLE = "obstacle";

/** What an obstacle's walls depend on: when this is the same, they are too (no need to work them out again). */
function shapeKey(doc, preset, level) {
  const s = doc.texture ?? {};
  return JSON.stringify([doc.x, doc.y, doc.width, doc.height, doc.lockRotation ? 0 : (doc.rotation ?? 0), s.scaleX ?? 1, s.scaleY ?? 1,
    collisionKey(preset.collision), level]);
}

/** The walls along a particle's collision lines: {c: [x0, y0, x1, y1], stops} (none for other tokens). */
export function obstacleSegments(doc, preset) {
  preset ??= doc.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset ? normalizePreset(doc.getFlag(MODULE_ID, FLAG_PARTICLE).preset) : null;
  if ( !preset?.collision ) return [];
  const f = frameOf(doc);
  const out = [];
  for ( const line of preset.collision.lines ) {
    for ( const [a, b] of lineSegments(line) ) {
      const p = toWorld(f, a);
      const q = toWorld(f, b);
      const c = [p.x, p.y, q.x, q.y].map(v => Math.round(v));
      if ( (c[0] !== c[2]) || (c[1] !== c[3]) ) out.push({c, stops: line.stops});
    }
  }
  return out;
}

export class ParticleObstacles {
  static #busy = new Set();

  static #again = new Set();

  static #timers = new Map();

  /** Bring a scene's obstacle walls in line with its particles soon (changes come in bursts). */
  static schedule(scene) {
    if ( !scene || !game.users.activeGM?.isSelf ) return;
    clearTimeout(this.#timers.get(scene.id));
    this.#timers.set(scene.id, setTimeout(() => {
      this.#timers.delete(scene.id);
      this.sync(scene);
    }, 100));
  }

  /** Keep a scene's obstacle walls in step with its particles (the active GM does it, on any scene). */
  static async sync(scene=canvas.scene) {
    if ( !scene?.walls || !game.users.activeGM?.isSelf ) return;
    if ( this.#busy.has(scene.id) ) {
      this.#again.add(scene.id);
      return;
    }
    this.#busy.add(scene.id);
    try {
      const hash = game.modules.get(HUB_ID)?.api?.math?.hashId ?? (v => JSON.stringify(v));
      const byToken = new Map();
      for ( const w of scene.walls.filter(w => w.getFlag(MODULE_ID, FLAG_OBSTACLE)) ) {
        const id = w.getFlag(MODULE_ID, FLAG_OBSTACLE).token;
        byToken.set(id, [...(byToken.get(id) ?? []), w]);
      }
      const remove = [];
      const create = [];
      for ( const doc of scene.tokens.filter(t => t.getFlag(MODULE_ID, FLAG_PARTICLE)) ) {
        const mine = byToken.get(doc.id) ?? [];
        byToken.delete(doc.id);
        const preset = normalizePreset(doc.getFlag(MODULE_ID, FLAG_PARTICLE).preset);
        if ( !preset.collision ) {
          remove.push(...mine.map(w => w.id));
          continue;
        }
        const level = doc.level ?? null;
        // Nothing it depends on has changed (and none deleted by hand): leave them be, without working them out
        const key = hash(shapeKey(doc, preset, level));
        const count = mine[0]?.getFlag(MODULE_ID, FLAG_OBSTACLE)?.count;
        if ( mine.length && (mine.length === count) && mine.every(w => w.getFlag(MODULE_ID, FLAG_OBSTACLE).key === key) ) continue;
        const segs = obstacleSegments(doc, preset);
        if ( !segs.length ) {
          remove.push(...mine.map(w => w.id));
          continue;
        }
        const sig = hash([segs, level]);
        // The same walls after all (and none deleted by hand)
        if ( (mine.length === segs.length) && mine.every(w => w.getFlag(MODULE_ID, FLAG_OBSTACLE).sig === sig) ) continue;
        remove.push(...mine.map(w => w.id));
        create.push(...segs.map(({c, stops}) => ({c, ...sensesFor(stops, {limited: true}), ...(level ? {levels: [level]} : {}),
          flags: {[MODULE_ID]: {[FLAG_OBSTACLE]: {token: doc.id, key, sig, count: segs.length}}}})));
      }
      // Walls of particles that are gone
      for ( const list of byToken.values() ) remove.push(...list.map(w => w.id));
      if ( remove.length ) await scene.deleteEmbeddedDocuments("Wall", remove, {[NO_HISTORY]: true});
      if ( create.length ) await scene.createEmbeddedDocuments("Wall", create, {[NO_HISTORY]: true});
    } catch(err) {
      console.error(`${MODULE_ID} | obstacles`, err);
    } finally {
      this.#busy.delete(scene.id);
    }
    if ( this.#again.delete(scene.id) ) await this.sync(scene);
  }
}
