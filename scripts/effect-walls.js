// Effect walls on the map. Every client draws them from the scene's flags, along the Foundry walls that carry them
// (walls that meet end to end make one run; open doors leave a gap) or along an animator path. For effects on paths,
// the active GM keeps real Foundry walls in step with the ones that block movement or sight, on every scene.

import {FLAG_WALLS, FLAG_WALL_EFFECT, HUB_ID, MODULE_ID, TOKENS_LAYER, animatorApi} from "./const.js";
import {normalizeWall, standsComplete} from "./wall-presets.js";
import {chainSegments, measureTrack, projectOnTrack, revealWindow, trackPoint, wallSegments} from "./wall-geometry.js";
import {layersKey, partMeshes, setPartLooks, tickWallParts, updateWallParts, wallParts} from "./wall-render.js";
import {lineTime} from "./line-shader.js";
import {normalizeEmitter} from "./emitter-presets.js";
import {emitterParticle, generatorConfig, startGenerator} from "./emitters.js";
import {emitterTextures} from "./textures.js";
import {Library} from "./library.js";
import {KEEP, SceneJob, applyWalls, wallsBy} from "./wall-sync.js";
import {levelSeen} from "./levels.js";
import {calmWallLook} from "./calm.js";

// Walls follow animator paths (Kostis's Actual Animator 1.3+ provides them as tracks)
const kaa = () => animatorApi(["track"]);

/** The walls of a scene, normalized, in a stable order. */
export function sceneWalls(scene=canvas.scene) {
  const raw = scene?.getFlag(MODULE_ID, FLAG_WALLS) ?? {};
  return Object.entries(raw).filter(([, w]) => w).map(([id, w]) => ({...normalizeWall(w), id}))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Seconds since a wall's reveal started (a wall that never started counts as long done). */
export function elapsedOf(wall) {
  const start = wall.reveal.start;
  return start === null ? 1e9 : Math.max(0, (game.time.serverTime - start) / 1000);
}

/** The Foundry walls that carry an effect wall. */
export function wallsOf(id, scene=canvas.scene) {
  return scene?.walls?.filter(w => w.getFlag(MODULE_ID, FLAG_WALL_EFFECT)?.id === id) ?? [];
}

/** Is a Foundry wall an open door (its effect leaves a gap there)? */
function isOpenDoor(w) {
  return (w.door > 0) && (w.ds === (CONST.WALL_DOOR_STATES?.OPEN ?? 1));
}

/** The Foundry walls of every effect wall on a scene, by effect wall (worked out once for a whole pass). */
export function wallGroups(scene=canvas.scene) {
  return scene?.walls ? wallsBy(scene, FLAG_WALL_EFFECT, f => f.id) : new Map();
}

/**
 * The measured track a wall follows, or null when it has no walls or path left.
 * @param {object} wall
 * @param {Scene} [scene]
 * @param {Map<string, WallDocument[]>} [groups]   From wallGroups (a pass over many effect walls)
 */
export function trackOf(wall, scene=canvas.scene, groups=null) {
  if ( wall.source.kind === "walls" ) {
    const segs = (groups ? (groups.get(wall.id) ?? []) : wallsOf(wall.id, scene)).filter(w => !isOpenDoor(w) && levelSeen(w.levels, scene))
      .map(w => ({c: [...w.c], order: Number(w.getFlag(MODULE_ID, FLAG_WALL_EFFECT)?.order) || 0}));
    const track = measureTrack(chainSegments(segs));
    return track.length > 0 ? {track, sig: trackSignature(track)} : null;
  }
  const api = kaa();
  if ( !api || !wall.source.animId ) return null;
  const anim = api.getAnimation(wall.source.animId, scene);
  if ( !anim ) return null;
  // (The animator hands out the same object until the animation changes: its track is worked out once)
  let geo = tracks.get(anim);
  if ( geo === undefined ) {
    const track = measureTrack(api.track(anim, {scene}));
    geo = track.length > 0 ? {track, sig: trackSignature(track)} : null;
    tracks.set(anim, geo);
  }
  return geo;
}

/** Tracks of animations worked out lately (by the animation object, which changes when the animation does). */
const tracks = new WeakMap();

/** A short fingerprint of a track's shape (meshes are only rebuilt when the shape itself changes). */
function trackSignature(track) {
  let h = 2166136261;
  for ( const pc of track.pieces ) {
    for ( let i = 0; i < pc.points.length; i++ ) h = Math.imul(h ^ Math.round(pc.points[i] * 10), 16777619);
    h = Math.imul(h ^ (pc.closed ? 1 : 2), 16777619);
  }
  return `${track.pieces.length}:${Math.round(track.length)}:${(h >>> 0).toString(36)}`;
}

export class EffectWalls {
  /** id → {def, key, track, container, meshes, gen, budget, look, offset} */
  static #entries = new Map();

  /** Unsaved edits shown on this client only (id → partial wall). */
  static #overrides = new Map();

  static #running = false;

  static get size() {
    return this.#entries.size;
  }

  /** The wall as drawn here (with any unsaved edits). */
  static #effective(def) {
    const o = this.#overrides.get(def.id);
    if ( !o ) return def;
    return normalizeWall({...def, ...o, look: {...def.look, ...(o.look ?? {})}, reveal: {...def.reveal, ...(o.reveal ?? {})},
      source: def.source, level: def.level, id: def.id});
  }

  /** Show unsaved edits of a wall on this client (null to stop). */
  static preview(id, partial) {
    if ( !id ) return;
    if ( partial ) this.#overrides.set(id, partial);
    else this.#overrides.delete(id);
    // (Only that wall: a slider's every step lands here)
    if ( !canvas?.ready ) return;
    const def = sceneWalls(canvas.scene).find(d => d.id === id);
    if ( !def ) return this.sync();
    if ( !this.#syncOne(this.#effective(def), canvas.scene, canvas.scene.dimensions.size) ) this.#drop(id);
    if ( this.#entries.size ) this.#start();
    else this.#stop();
  }

  /**
   * Bring the drawn walls in line with the scene.
   * @param {object} [options]
   * @param {Set<string>} [options.anims]   Only the walls along these animations changed (the rest stay as they are)
   */
  static sync({anims=null}={}) {
    if ( !canvas?.ready ) return this.clear();
    const scene = canvas.scene;
    const defs = sceneWalls(scene).map(d => this.#effective(d));
    const grid = scene.dimensions.size;
    const groups = wallGroups(scene);
    const wanted = new Set();
    for ( const def of defs ) {
      const along = (def.source.kind === "path") && anims?.has(def.source.animId);
      if ( anims && !along ) {
        if ( this.#entries.has(def.id) ) wanted.add(def.id);
        continue;
      }
      if ( this.#syncOne(def, scene, grid, groups) ) wanted.add(def.id);
    }
    for ( const id of [...this.#entries.keys()] ) {
      if ( !wanted.has(id) ) this.#drop(id);
    }
    if ( this.#entries.size ) this.#start();
    else this.#stop();
  }

  static #drop(id) {
    const e = this.#entries.get(id);
    if ( !e ) return;
    this.#destroy(e);
    this.#entries.delete(id);
  }

  /** Draw one wall as it is now. Resolves false when it isn't drawn here (hidden, another level, nothing to follow). */
  static #syncOne(def, scene, grid, groups=null) {
    if ( def.hidden && !game.user.isGM ) return false;
    // (Like tokens: on its own level, or one the viewed level can see)
    if ( !levelSeen([def.level]) ) return false;
    const geo = trackOf(def, scene, groups);
    if ( !geo ) return false;
    const look = calmWallLook({...def.look, widthPx: def.look.width * grid});
    // The meshes are rebuilt only when the shape changes: the path, the width or the layers
    const key = `${def.source.animId ?? "walls"}:${geo.sig}:${look.widthPx}:${layersKey(look)}`;
    let e = this.#entries.get(def.id);
    if ( !e || (e.key !== key) ) {
      if ( e ) this.#destroy(e);
      const container = new foundry.canvas.primary.PrimaryCanvasParticleContainer();
      const parts = wallParts(geo.track, look, grid);
      for ( const m of partMeshes(parts) ) container.addChild(m);
      canvas.primary.addChild(container);
      e = {key, track: geo.track, container, parts, gen: null, genKey: null, budget: 0, offset: {x: 0, y: 0}};
      this.#entries.set(def.id, e);
    }
    e.def = def;
    e.look = look;
    setPartLooks(e.parts, look, grid);
    e.container.elevation = def.elevation;
    e.container.sortLayer = def.below ? TOKENS_LAYER - 10 : TOKENS_LAYER + 10;
    const win = this.#safeWindow(e);
    updateWallParts(e.parts, win, lineTime());
    this.#syncEmitter(e);
    return true;
  }

  /** The visible part of a wall right now (also where it is: a wall following a token runs where the token runs). */
  static #window(e) {
    const def = e.def;
    let head = null;
    let cycles = null;
    e.offset = {x: 0, y: 0};
    if ( def.reveal.mode === "follow" ) {
      const doc = canvas.scene.tokens.get(def.reveal.token);
      const c = doc?.object?.center;
      // A token hidden by the GM leaves no trail for players
      if ( c && !(doc.hidden && !game.user.isGM) ) {
        const api = kaa();
        // A relative animation runs where the token began: the trail is drawn there, behind the token
        const off = api?.trackOffset?.(def.source.animId, doc) ?? {x: 0, y: 0};
        e.offset = {x: off.x || 0, y: off.y || 0};
        head = projectOnTrack(e.track, {x: c.x - e.offset.x, y: c.y - e.offset.y})?.u ?? null;
        cycles = api?.status(doc)?.cycles ?? 0;
      }
    }
    return revealWindow(def.reveal, {length: e.track.length, closed: e.track.closed, grid: canvas.dimensions.size,
      elapsed: elapsedOf(def), head, cycles});
  }

  /** The window, or nothing shown when it can't be worked out (never let one wall break the canvas). */
  static #safeWindow(e) {
    try {
      return this.#window(e);
    } catch(err) {
      console.error(`${MODULE_ID} | effect wall "${e.def?.name}"`, err);
      return {a: 0, span: 0, alpha: 0, taper: 0, front: 0};
    }
  }

  /** Particles drifting off the revealed part of the wall (embers, sparks…). */
  static #syncEmitter(e) {
    const def = e.def;
    const key = def.emitter && (game.settings.get(MODULE_ID, "emitters") !== false)
      ? JSON.stringify([def.emitter, def.look.palette, def.elevation, def.below]) : null;
    if ( key === e.genKey ) return;
    this.#stopEmitter(e);
    e.genKey = key;
    if ( !key ) return;
    const emitter = Library.get("emitters", def.emitter);
    if ( !emitter ) return;
    const source = {kind: "mote", palette: def.look.palette, look: {glow: 0.8, core: 0.8}};
    // (While a wall is previewed each colour step makes new textures: they are its own, not kept for later)
    const own = this.#overrides.has(def.id);
    const textures = emitterTextures(emitterParticle(emitter, source), {cache: !own});
    e.ownTextures = own ? textures : null;
    const cfg = generatorConfig({...normalizeEmitter(emitter), rate: 0, area: "point"},
      {anchor: null, grid: canvas.dimensions.size, textures, elevation: def.elevation});
    try {
      // Embers rise just above the wall itself
      e.gen = startGenerator(new foundry.canvas.animation.ParticleGenerator(cfg), e.container.sortLayer + 1);
    } catch(err) {
      console.error(`${MODULE_ID} | wall emitter`, err);
    }
  }

  static #spawn(e, win, dt) {
    const def = e.def;
    if ( !e.gen || !def.emitterRate || !(win.span > 0) || !(win.alpha > 0) || !e.container.visible ) return;
    // Only the part of the window that is on the path (open paths end; loops wrap)
    let a = win.a;
    let span = win.span;
    if ( !e.track.closed ) {
      const lo = Math.max(0, a);
      const hi = Math.min(e.track.length, a + span);
      a = lo;
      span = hi - lo;
      if ( !(span > 0) ) return;
    }
    e.budget += def.emitterRate * (span / Math.max(1, canvas.dimensions.size * 4)) * dt;
    let n = Math.min(20, Math.floor(e.budget));
    e.budget -= n;
    const half = e.look.widthPx * 0.4;
    while ( n-- > 0 ) {
      const p = trackPoint(e.track, a + (Math.random() * span));
      if ( !p ) break;
      const off = (Math.random() * 2 - 1) * half;
      e.gen.spawnParticle({position: {x: p.x - (Math.sin(p.angle) * off) + e.offset.x, y: p.y + (Math.cos(p.angle) * off) + e.offset.y}});
    }
  }

  static #stopEmitter(e) {
    e.gen?.stop({hard: true});
    e.gen = null;
    for ( const t of e.ownTextures ?? [] ) t.destroy(true);
    e.ownTextures = null;
  }

  static #destroy(e) {
    this.#stopEmitter(e);
    e.container.destroy({children: true});
  }

  static #last = 0;

  static #tick() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - (this.#last || now)) / 1000);
    this.#last = now;
    const t = lineTime();
    for ( const e of this.#entries.values() ) {
      // An error here would stop the whole canvas from drawing (PIXI only asks for the next frame afterwards)
      try {
        const win = this.#window(e);
        const ghost = e.def.hidden ? 0.45 : 1;
        e.container.visible = win.alpha > 0;
        e.container.position.set(e.offset.x, e.offset.y);
        tickWallParts(e.parts, win, t, ghost);
        this.#spawn(e, win, dt);
      } catch(err) {
        e.container.visible = false;
        if ( !e.failed ) console.error(`${MODULE_ID} | effect wall "${e.def?.name}"`, err);
        e.failed = true;
      }
    }
  }

  static #start() {
    if ( this.#running ) return;
    this.#running = true;
    this.#last = 0;
    canvas.app.ticker.add(this.#tick, this);
  }

  static #stop() {
    if ( !this.#running ) return;
    canvas.app?.ticker?.remove(this.#tick, this);
    this.#running = false;
  }

  static clear() {
    this.#stop();
    for ( const e of this.#entries.values() ) this.#destroy(e);
    this.#entries.clear();
  }

  /** Where a wall currently shows (for the manager). */
  static windowOf(id) {
    const e = this.#entries.get(id);
    return e ? {...this.#safeWindow(e), length: e.track.length, closed: e.track.closed} : null;
  }
}

/* -------------------------------------------- */
/*  Real walls (active GM only)                 */
/* -------------------------------------------- */

const SENSE = () => CONST.EDGE_SENSE_TYPES ?? {NONE: 0, NORMAL: 20};

/**
 * What a wall stops, as its senses: none, move (movement), sight (sight and light) or all. `limited`: sight and light
 * pass one such wall but not two (you see into a closed ring of them, not through it).
 */
export function sensesFor(blocks, {limited=false}={}) {
  const S = SENSE();
  const on = S.NORMAL;
  const see = limited ? (S.LIMITED ?? 10) : on;
  const off = S.NONE;
  const move = (blocks === "move") || (blocks === "all");
  const sight = (blocks === "sight") || (blocks === "all");
  return {move: move ? (CONST.WALL_MOVEMENT_TYPES?.NORMAL ?? on) : (CONST.WALL_MOVEMENT_TYPES?.NONE ?? off),
    sight: sight ? see : off, light: sight ? see : off, sound: off};
}

/**
 * Wall data for a blocking mode. The flag names the effect wall and the animator path it follows (other modules read
 * `animId`: Auto-Patrol lets a patrol walk through walls painted along its own route).
 */
function wallData(c, def, sig, count) {
  return {
    c, ...sensesFor(def.blocks), door: 0, dir: 0,
    // On a scene with levels, only on the effect wall's own level (no levels = every level)
    levels: def.level ? [def.level] : [],
    flags: {[MODULE_ID]: {effectWall: {id: def.id, sig, count, animId: def.source.animId ?? null}}}
  };
}

export class EffectWallBlocks {
  /** Scenes waiting for a growing wall to finish (scene id → timer): it becomes solid then. */
  static #wakes = new Map();

  static #job = new SceneJob(scene => EffectWallBlocks.#sync(scene), {delay: 120, label: "effect wall blocking"});

  /** Effect walls whose real walls were changed by hand: put right, whatever their signature says. */
  static #repair = new Set();

  /** Keep a scene's real walls in step with its blocking effect walls (any scene, not only the one being viewed). */
  static async sync(scene=canvas.scene) {
    if ( !scene?.walls || !game.users.activeGM?.isSelf ) return;
    return this.#job.now(scene);
  }

  /** Soon (changes come in bursts). */
  static schedule(scene) {
    if ( !scene?.walls || !game.users.activeGM?.isSelf ) return;
    this.#job.schedule(scene);
  }

  /** A real wall of an effect wall was changed or deleted by someone (not by this module): put it right. */
  static repair(wall) {
    const id = wall.getFlag?.(MODULE_ID, "effectWall")?.id;
    if ( !id || !wall.parent ) return;
    this.#repair.add(id);
    this.schedule(wall.parent);
  }

  static async #sync(scene) {
    const api = kaa();
    const grid = scene.dimensions.size;
    const hash = game.modules.get(HUB_ID)?.api?.math?.hashId ?? (v => JSON.stringify(v));
    const have = wallsBy(scene, "effectWall", f => f.id);
    const groups = wallGroups(scene);
    const want = new Map();
    let soonest = Infinity;
    for ( const def of sceneWalls(scene) ) {
      const mine = have.get(def.id) ?? [];
      const repair = this.#repair.delete(def.id);
      // A wall still growing becomes solid when it has grown: come back then
      if ( (def.blocks !== "none") && !def.hidden && (def.reveal.mode === "grow") && (def.reveal.then === "stay") ) {
        const left = def.reveal.duration - elapsedOf(def);
        if ( left > 0 ) soonest = Math.min(soonest, left);
      }
      // (An effect on walls blocks what its walls block: nothing to add)
      const wanted = api && (def.source.kind === "path") && (def.blocks !== "none") && !def.hidden && standsComplete(def, elapsedOf(def));
      const geo = wanted ? trackOf(def, scene, groups) : null;
      if ( !geo ) continue;
      // (From the track's own fingerprint: the walls are only worked out when the track or settings change)
      const sig = hash([geo.sig, def.blocks, def.source.animId, def.level, grid]);
      // Unchanged (and none deleted by hand): leave them be
      if ( !repair && mine.length && mine.every(w => w.getFlag(MODULE_ID, "effectWall").sig === sig)
        && (mine.length === mine[0].getFlag(MODULE_ID, "effectWall").count) ) {
        want.set(def.id, KEEP);
        continue;
      }
      const segs = wallSegments(geo.track, grid * 0.06);
      want.set(def.id, segs.map(c => wallData(c, def, sig, segs.length)));
    }
    await applyWalls(scene, have, want);
    this.#wake(scene, soonest);
  }

  static #wake(scene, seconds) {
    clearTimeout(this.#wakes.get(scene.id));
    this.#wakes.delete(scene.id);
    if ( !Number.isFinite(seconds) ) return;
    this.#wakes.set(scene.id, setTimeout(() => {
      this.#wakes.delete(scene.id);
      this.schedule(scene);
    }, (seconds * 1000) + 250));
  }

  /** Forget the timers (nothing waits for a wall to finish growing). */
  static stop() {
    for ( const t of this.#wakes.values() ) clearTimeout(t);
    this.#wakes.clear();
  }
}
