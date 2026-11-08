// Particles as obstacles: real Foundry walls along the collision lines drawn on a particle (collision.js), each line
// stopping movement, sight and light, or both. The active GM keeps them in step on every scene: they move, turn and
// grow with the particle and go with it (and with Kostis's Actual Animator's paths while they play). A ring's sight and
// light pass one of its walls but not two: players see into it (and the particle's own light gets out) but not through
// it; an open line blocks them outright. Hidden particles stop nothing. The walls carry the flag
// `obstacle: {token, key, sig, count}`.

import {ANIMATOR_ID, FLAG_PARTICLE, HUB_ID, MODULE_ID} from "./const.js";
import {normalizePreset} from "./presets.js";
import {frameOf, toWorld} from "./shape-frame.js";
import {collisionKey, lineSegments, normalizeCollision} from "./collision.js";
import {sensesFor} from "./effect-walls.js";
import {KEEP, SceneJob, applyWalls, wallsBy} from "./wall-sync.js";

export const FLAG_OBSTACLE = "obstacle";

/**
 * Players' particles (a player owns them, and can change their lines): at most this many lines of this many points
 * each, and this many walls on a scene in all (more and the rest stop nothing).
 */
export const PLAYER_COLLISION = {lines: 4, points: 32, walls: 256};

/** A player owns this particle. */
function playerOwned(doc) {
  return game.users.some(u => !u.isGM && doc.testUserPermission?.(u, "OWNER"));
}

/** A collision cut down to what a player's particle may have. */
export function playerCollision(c) {
  return normalizeCollision({lines: (c?.lines ?? []).slice(0, PLAYER_COLLISION.lines)
    .map(l => ({...l, points: (l.points ?? []).slice(0, PLAYER_COLLISION.points)}))});
}

/** Kostis's Actual Animator is playing a path on this token (it draws it moving without saving where it is). */
function animated(doc) {
  const pb = doc.getFlag?.(ANIMATOR_ID, "playback");
  return !!pb && !pb.paused;
}

/**
 * Where a particle stands for its walls: where it is saved, not where a move is drawing it on its way there. While an
 * animator path plays it, where this screen draws it (the active GM follows it).
 */
export function standingOf(doc) {
  const src = doc._source ?? doc;
  const live = animated(doc) && !!doc.object;
  return {x: live ? doc.x : src.x, y: live ? doc.y : src.y, rotation: live ? doc.rotation : src.rotation,
    width: src.width, height: src.height, lockRotation: src.lockRotation,
    // (Its saved scale: the animator's height grows the picture, not the particle)
    scaleX: src.texture?.scaleX ?? 1, scaleY: src.texture?.scaleY ?? 1};
}

/** What an obstacle's walls depend on: when this is the same, they are too (no need to work them out again). */
function shapeKey(at, preset, level) {
  return JSON.stringify([at.x, at.y, at.width, at.height, at.lockRotation ? 0 : (at.rotation ?? 0), at.scaleX, at.scaleY,
    collisionKey(preset.collision), level]);
}

/** The walls along a particle's collision lines: {c: [x0, y0, x1, y1], stops, closed} (none for other tokens). */
export function obstacleSegments(doc, preset, at=standingOf(doc)) {
  preset ??= doc.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset ? normalizePreset(doc.getFlag(MODULE_ID, FLAG_PARTICLE).preset) : null;
  if ( !preset?.collision ) return [];
  const f = frameOf(doc, at);
  const out = [];
  for ( const line of preset.collision.lines ) {
    for ( const [a, b] of lineSegments(line) ) {
      const p = toWorld(f, a);
      const q = toWorld(f, b);
      const c = [p.x, p.y, q.x, q.y].map(v => Math.round(v));
      if ( (c[0] !== c[2]) || (c[1] !== c[3]) ) out.push({c, stops: line.stops, closed: !!line.closed});
    }
  }
  return out;
}

/** A wall of an obstacle. A ring's sight is limited (seen into, not through); an open line's blocks outright. */
function obstacleWall({c, stops, closed}, level, flag) {
  return {c, ...sensesFor(stops, {limited: closed}), levels: level ? [level] : [], flags: {[MODULE_ID]: {[FLAG_OBSTACLE]: flag}}};
}

export class ParticleObstacles {
  static #job = new SceneJob(scene => ParticleObstacles.#sync(scene), {delay: 100, label: "obstacles"});

  /** Particles whose walls were changed by hand: worked out again, whatever their key says. */
  static #repair = new Set();

  /** Bring a scene's obstacle walls in line with its particles soon (changes come in bursts). */
  static schedule(scene) {
    if ( !scene || !game.users.activeGM?.isSelf ) return;
    this.#job.schedule(scene);
  }

  /** Keep a scene's obstacle walls in step with its particles (the active GM does it, on any scene). */
  static async sync(scene=canvas.scene) {
    if ( !scene?.walls || !game.users.activeGM?.isSelf ) return;
    return this.#job.now(scene);
  }

  /** A wall of an obstacle was changed or deleted by someone (not by this module): put it right. */
  static repair(wall) {
    const id = wall.getFlag?.(MODULE_ID, FLAG_OBSTACLE)?.token;
    if ( !id || !wall.parent ) return;
    this.#repair.add(id);
    this.schedule(wall.parent);
  }

  /** While animator paths play particles with collision on the viewed scene, their walls follow (a few times a second). */
  static follow() {
    const scene = canvas?.scene;
    if ( !scene || !game.users.activeGM?.isSelf ) return;
    const moving = scene.tokens.some(t => t.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset?.collision?.lines?.length && animated(t));
    if ( moving ) this.schedule(scene);
  }

  static async #sync(scene) {
    const hash = game.modules.get(HUB_ID)?.api?.math?.hashId ?? (v => JSON.stringify(v));
    const have = wallsBy(scene, FLAG_OBSTACLE, f => f.token);
    const want = new Map();
    let budget = PLAYER_COLLISION.walls;
    for ( const doc of scene.tokens ) {
      const flag = doc.getFlag(MODULE_ID, FLAG_PARTICLE);
      if ( !flag ) continue;
      const mine = have.get(doc.id) ?? [];
      const repair = this.#repair.delete(doc.id);
      let preset = normalizePreset(flag.preset);
      const player = !!preset.collision && playerOwned(doc);
      if ( player ) preset = {...preset, collision: playerCollision(preset.collision)};
      // (No lines, or hidden: nothing to stop. Missing from `want`: its walls go)
      if ( !preset.collision || (doc._source?.hidden ?? doc.hidden) ) continue;
      const level = doc.level ?? null;
      const at = standingOf(doc);
      // Nothing it depends on has changed (and none deleted by hand): leave them be, without working them out
      const key = hash(shapeKey(at, preset, level));
      const count = mine[0]?.getFlag(MODULE_ID, FLAG_OBSTACLE)?.count;
      if ( !repair && mine.length && (mine.length === count) && mine.every(w => w.getFlag(MODULE_ID, FLAG_OBSTACLE).key === key)
        && (!player || (count <= budget)) ) {
        if ( player ) budget -= count;
        want.set(doc.id, KEEP);
        continue;
      }
      const segs = obstacleSegments(doc, preset, at);
      if ( player ) {
        // (Over the players' share of walls on this scene: this one stops nothing)
        if ( segs.length > budget ) continue;
        budget -= segs.length;
      }
      const sig = hash([segs, level]);
      want.set(doc.id, segs.map(s => obstacleWall(s, level, {token: doc.id, key, sig, count: segs.length})));
    }
    await applyWalls(scene, have, want);
  }
}
