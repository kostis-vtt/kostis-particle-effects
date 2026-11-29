// Real walls the module keeps in step with something else: a particle's collision lines (obstacles.js) and effect
// walls that block (effect-walls.js). The active GM works out the walls each owner should have; the scene's walls are
// then moved into place (the same walls: no moment without them, and their ids stay), and only the difference is
// created or deleted.

import {MODULE_ID, NO_HISTORY} from "./const.js";

/** An owner whose walls are as they should be: leave them alone. */
export const KEEP = Symbol("keep");

/**
 * A scene's walls carrying one of the module's flags, by owner.
 * @param {Scene} scene
 * @param {string} flag
 * @param {(value: object) => string} ownerOf   The owner named in the flag
 * @returns {Map<string, WallDocument[]>}
 */
export function wallsBy(scene, flag, ownerOf) {
  const out = new Map();
  for ( const w of scene.walls ) {
    const value = w.getFlag?.(MODULE_ID, flag);
    if ( !value ) continue;
    const id = ownerOf(value);
    const list = out.get(id);
    if ( list ) list.push(w);
    else out.set(id, [w]);
  }
  return out;
}

/** The wall already is this (nothing to send). */
function same(w, d) {
  const levels = [...(w.levels ?? [])].sort().join();
  // (A door or a one-way wall made of it by hand is put right too)
  return (String(w.c) === String(d.c)) && (w.move === d.move) && (w.sight === d.sight) && (w.light === d.light)
    && (w.sound === d.sound) && ((w.door ?? 0) === (d.door ?? 0)) && ((w.dir ?? 0) === (d.dir ?? 0))
    && (levels === [...(d.levels ?? [])].sort().join())
    && (JSON.stringify(w.flags?.[MODULE_ID]) === JSON.stringify(d.flags?.[MODULE_ID]));
}

/**
 * Bring walls in line with what their owners want. An owner's walls are updated in place; only the extra ones are
 * created or deleted. Owners that want KEEP are left alone; owners missing from `want` lose their walls.
 * @param {Scene} scene
 * @param {Map<string, WallDocument[]>} have       From wallsBy
 * @param {Map<string, object[]|KEEP>} want         Wall data per owner (each with `levels`, so a moved wall loses old ones)
 * @returns {Promise<{update: number, create: number, remove: number}>}
 */
export async function applyWalls(scene, have, want) {
  const update = [];
  const create = [];
  const remove = [];
  for ( const [owner, walls] of have ) {
    const next = want.get(owner);
    if ( next === KEEP ) continue;
    const list = next ?? [];
    walls.forEach((w, i) => {
      if ( i >= list.length ) remove.push(w.id);
      else if ( !same(w, list[i]) ) update.push({_id: w.id, ...list[i]});
    });
  }
  for ( const [owner, list] of want ) {
    if ( list === KEEP ) continue;
    for ( let i = have.get(owner)?.length ?? 0; i < list.length; i++ ) create.push(list[i]);
  }
  const options = {[NO_HISTORY]: true};
  // Moved first, then added, then removed: never a moment without walls where there should be some
  if ( update.length ) await scene.updateEmbeddedDocuments("Wall", update, options);
  if ( create.length ) await scene.createEmbeddedDocuments("Wall", create, options);
  if ( remove.length ) await scene.deleteEmbeddedDocuments("Wall", remove, options);
  return {update: update.length, create: create.length, remove: remove.length};
}

/**
 * A job the active GM runs on one scene at a time: asked again while it runs, it runs once more afterwards; scheduled,
 * it waits for a burst of changes to end (and runs only if this client is still the active GM then).
 */
export class SceneJob {
  #busy = new Set();

  #again = new Set();

  #timers = new Map();

  /**
   * @param {(scene: Scene) => Promise<void>} run
   * @param {object} [options]
   * @param {number} [options.delay]   How long a scheduled run waits (ms)
   * @param {string} [options.label]  For the console, when it fails
   */
  constructor(run, {delay=100, label="walls"}={}) {
    this.run = run;
    this.delay = delay;
    this.label = label;
  }

  schedule(scene) {
    if ( !scene ) return;
    clearTimeout(this.#timers.get(scene.id));
    this.#timers.set(scene.id, setTimeout(() => {
      this.#timers.delete(scene.id);
      this.now(scene);
    }, this.delay));
  }

  async now(scene) {
    if ( !scene?.walls || !game.users.activeGM?.isSelf ) return;
    if ( this.#busy.has(scene.id) ) {
      this.#again.add(scene.id);
      return;
    }
    this.#busy.add(scene.id);
    try {
      await this.run(scene);
    } catch(err) {
      console.error(`${MODULE_ID} | ${this.label}`, err);
    } finally {
      this.#busy.delete(scene.id);
    }
    if ( this.#again.delete(scene.id) ) await this.now(scene);
  }
}
