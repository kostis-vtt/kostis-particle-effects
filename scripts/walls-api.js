// Effect walls: create, change and remove them (every change can be undone). Scene flags hold the effects; each is
// drawn along the Foundry walls that carry it (any kind: walls, doors, windows, invisible walls…) or along an
// animator path.

import {DEL, FLAG_WALLS, FLAG_WALL_EFFECT, MODULE_ID, NO_HISTORY, animatorApi} from "./const.js";
import {normalizeWall} from "./wall-presets.js";
import {sceneWalls, sensesFor, wallsOf} from "./effect-walls.js";
import {measureTrack, wallSegments} from "./wall-geometry.js";
import {Library} from "./library.js";
import {REPLACE, remember} from "./undo.js";
import {loc} from "./i18n.js";

// Paths come from Kostis's Actual Animator 1.3+
const kaa = () => animatorApi(["track", "draw"]);
const sceneOf = scene => (typeof scene === "string" ? game.scenes.get(scene) : (scene ?? canvas.scene));

function raw(scene, id) {
  const w = scene?.getFlag(MODULE_ID, FLAG_WALLS)?.[id];
  return w ? foundry.utils.deepClone(w) : null;
}

/** The level new walls go on: the viewed one, on a scene that has more than one. */
function levelFor(scene) {
  if ( !((scene?.levels?.size ?? 0) > 1) ) return null;
  return scene === canvas.scene ? (canvas.level?.id ?? null) : (scene.initialLevel?.id ?? null);
}

function write(scene, entries) {
  return scene.update({flags: {[MODULE_ID]: {[FLAG_WALLS]: entries}}}, {render: false});
}

/** Wall documents from walls, documents or ids. */
function wallDocs(walls, scene) {
  const list = Array.isArray(walls) || (walls instanceof Set) ? [...walls] : [walls];
  return list.map(w => (typeof w === "string" ? scene.walls.get(w) : (w?.document ?? w))).filter(w => w?.documentName === "Wall");
}

/** The effect a wall carries now (to put back on undo). */
const carried = w => {
  const f = w.getFlag(MODULE_ID, FLAG_WALL_EFFECT);
  return f ? {...f} : null;
};

/** Give walls their effects (or none: null), as one update. */
function setCarried(scene, list) {
  const updates = list.filter(e => scene.walls.has(e._id))
    .map(e => ({_id: e._id, flags: {[MODULE_ID]: {[FLAG_WALL_EFFECT]: e.value ? REPLACE(e.value) : DEL()}}}));
  return updates.length ? scene.updateEmbeddedDocuments("Wall", updates, {[NO_HISTORY]: true}) : null;
}

/** The straight segments along pieces of path ({points: [x0, y0, ...], closed}), as wall coordinates. */
function segmentsOf(pieces) {
  const out = [];
  for ( const pc of pieces ) {
    const P = pc.points;
    for ( let i = 2; i + 1 < P.length; i += 2 ) {
      const c = [P[i - 2], P[i - 1], P[i], P[i + 1]].map(v => Math.round(v));
      if ( (c[0] !== c[2]) || (c[1] !== c[3]) ) out.push(c);
    }
  }
  return out;
}

export const Walls = {
  /** Every effect wall on a scene. */
  list: scene => sceneWalls(sceneOf(scene)),

  get: (id, scene) => sceneWalls(sceneOf(scene)).find(w => w.id === id) ?? null,

  /** The Foundry walls an effect is drawn along. */
  wallsOf: (id, scene) => wallsOf(id, sceneOf(scene)),

  /**
   * Make an effect wall.
   * @param {object} data      {preset (id, name or a preset object), source: {kind: "walls"} or {animId}, name, look,
   *                            reveal, blocks, emitter, emitterRate, below, elevation}
   * @param {object} [options]
   * @param {boolean} [options.record=true]   Record an undo step
   * @param {string} [options.id]             Its id (a new one by default)
   */
  async create(data, {scene, record=true, id}={}) {
    scene = sceneOf(scene);
    const preset = data.preset ? Library.get("walls", data.preset) : null;
    const base = preset ? {name: preset.name, look: preset.look, reveal: preset.reveal, blocks: preset.blocks, emitter: preset.emitter,
      emitterRate: preset.emitterRate, below: preset.below} : {};
    // On a scene with several levels a new wall belongs to the level being viewed (like Foundry's own placeables)
    const level = data.level !== undefined ? data.level : levelFor(scene);
    const wall = normalizeWall({
      ...base, ...data, level,
      look: {...(base.look ?? {}), ...(data.look ?? {})},
      reveal: {...(base.reveal ?? {}), ...(data.reveal ?? {}), start: game.time.serverTime},
      preset: preset?.id ?? null
    });
    wall.id = id ?? foundry.utils.randomID(10);
    await write(scene, {[wall.id]: wall});
    if ( record ) remember(loc("KPE.Undo.CreateWall", {name: wall.name}), () => write(scene, {[wall.id]: DEL()}), scene);
    return wall;
  },

  /**
   * Put an effect on Foundry walls, any kind (walls, doors, windows, invisible walls…): one effect along all of them,
   * joined where they meet. Walls that carried another effect leave it.
   * @param {string|object} presetRef      A wall preset (id, name or data)
   * @param {WallDocument[]|Wall[]|string[]} walls
   * @returns {Promise<object|null>}       The new effect wall
   */
  async apply(presetRef, walls, {scene, name}={}) {
    scene = sceneOf(scene);
    const docs = wallDocs(walls, scene);
    const preset = Library.get("walls", presetRef);
    if ( !scene || !docs.length || !preset ) return null;
    const before = docs.map(w => ({_id: w.id, value: carried(w)}));
    const wall = await this.create({preset, source: {kind: "walls"}, ...(name ? {name} : {})}, {scene, record: false});
    await setCarried(scene, docs.map((w, order) => ({_id: w.id, value: {id: wall.id, order}})));
    remember(loc("KPE.Undo.ApplyWall", {name: wall.name, count: docs.length}), async () => {
      await setCarried(scene, before);
      await write(scene, {[wall.id]: DEL()});
    }, scene);
    return wall;
  },

  /**
   * Forget effects on walls that no wall carries any more (their walls were deleted, or given another effect). Done by
   * the active GM after a reload: until then an undo may still bring their walls back.
   */
  async prune(scene) {
    scene = sceneOf(scene);
    if ( !scene || !game.users.activeGM?.isSelf ) return 0;
    const carriedBy = new Set(scene.walls.map(w => w.getFlag(MODULE_ID, FLAG_WALL_EFFECT)?.id).filter(Boolean));
    const empty = sceneWalls(scene).filter(d => (d.source.kind === "walls") && !carriedBy.has(d.id));
    if ( empty.length ) await write(scene, Object.fromEntries(empty.map(d => [d.id, DEL()])));
    return empty.length;
  },

  /** Take the effect off some walls (the walls stay). */
  async unapply(walls, {scene}={}) {
    scene = sceneOf(scene);
    const docs = wallDocs(walls, scene).filter(w => w.getFlag(MODULE_ID, FLAG_WALL_EFFECT));
    if ( !docs.length ) return 0;
    const before = docs.map(w => ({_id: w.id, value: carried(w)}));
    await setCarried(scene, docs.map(w => ({_id: w.id, value: null})));
    remember(loc("KPE.Undo.UnapplyWall", {count: docs.length}), () => setCarried(scene, before), scene);
    return docs.length;
  },

  /** Put some walls on an effect that is already on the scene (they join it, after its own walls). */
  async join(id, walls, {scene}={}) {
    scene = sceneOf(scene);
    const docs = wallDocs(walls, scene);
    if ( !raw(scene, id) || !docs.length ) return 0;
    const before = docs.map(w => ({_id: w.id, value: carried(w)}));
    const last = Math.max(-1, ...wallsOf(id, scene).map(w => Number(w.getFlag(MODULE_ID, FLAG_WALL_EFFECT).order) || 0));
    await setCarried(scene, docs.map((w, i) => ({_id: w.id, value: {id, order: last + 1 + i}})));
    remember(loc("KPE.Undo.ApplyWall", {name: raw(scene, id)?.name ?? "", count: docs.length}), () => setCarried(scene, before), scene);
    return docs.length;
  },

  /**
   * Make Foundry walls along pieces of path and put an effect on them (a drawn rectangle or circle, a seal's ring).
   * What the new walls stop comes from the effect (`blocks`), unless given.
   * @param {object} data                       Like create(): {preset, name, look, …}
   * @param {{points: number[], closed: boolean}[]} pieces
   * @param {object} [options]
   * @param {string} [options.blocks]           none, move, sight or all
   * @param {number} [options.tolerance]        Fewer walls: leave out points that add less than this (px)
   * @param {boolean} [options.record=true]     Record an undo step
   * @returns {Promise<{wall: object, walls: string[]}|null>}   The effect and its new walls' ids
   */
  async build(data, pieces, {scene, blocks, tolerance, record=true}={}) {
    scene = sceneOf(scene);
    const segs = tolerance ? wallSegments(measureTrack(pieces ?? []), tolerance) : segmentsOf(pieces ?? []);
    if ( !scene || !segs.length ) return null;
    const wall = await this.create({...data, source: {kind: "walls"}}, {scene, record: false});
    const level = wall.level;
    const made = await scene.createEmbeddedDocuments("Wall", segs.map((c, order) => ({
      c, ...sensesFor(blocks ?? wall.blocks), ...(level ? {levels: [level]} : {}),
      flags: {[MODULE_ID]: {[FLAG_WALL_EFFECT]: {id: wall.id, order}}}
    })), {[NO_HISTORY]: true});
    const ids = (made ?? []).map(w => w.id);
    if ( record ) {
      remember(loc("KPE.Undo.BuildWall", {name: wall.name}), async () => {
        const live = ids.filter(id => scene.walls.has(id));
        if ( live.length ) await scene.deleteEmbeddedDocuments("Wall", live, {[NO_HISTORY]: true});
        await write(scene, {[wall.id]: DEL()});
      }, scene);
    }
    return {wall, walls: ids};
  },

  /**
   * Change a wall. `look` and `reveal` are merged; changing how it appears restarts it.
   * @param {string} id
   * @param {object} changes
   */
  async update(id, changes, {scene, label}={}) {
    scene = sceneOf(scene);
    const cur = raw(scene, id);
    if ( !cur ) return null;
    const curN = normalizeWall(cur);
    const reveal = {...curN.reveal, ...(changes.reveal ?? {})};
    const restart = changes.reveal && ["mode", "direction", "duration", "then"].some(k => (k in changes.reveal) && (changes.reveal[k] !== curN.reveal[k]));
    if ( restart && !("start" in changes.reveal) ) reveal.start = game.time.serverTime;
    const next = normalizeWall({...curN, ...changes, look: {...curN.look, ...(changes.look ?? {})}, reveal, source: changes.source ?? curN.source,
      level: "level" in changes ? changes.level : curN.level});
    next.id = id;
    await write(scene, {[id]: REPLACE(next)});
    remember(label ?? loc("KPE.Undo.ChangeWall", {name: next.name}), () => write(scene, {[id]: REPLACE(cur)}), scene);
    return next;
  },

  /** Start a wall's reveal over (grow, train). */
  restart(id, {scene}={}) {
    return this.update(id, {reveal: {start: game.time.serverTime}}, {scene, label: loc("KPE.Undo.RestartWall")});
  },

  /**
   * Remove an effect wall. On walls, they stay (plain walls again) unless `withWalls`; on a path, the path stays
   * unless `withPath`.
   * @param {string} id
   * @param {object} [options]
   * @param {boolean} [options.withPath=false]
   * @param {boolean} [options.withWalls=false]
   */
  async remove(id, {scene, withPath=false, withWalls=false}={}) {
    scene = sceneOf(scene);
    const cur = raw(scene, id);
    if ( !cur ) return false;
    const api = kaa();
    const animId = cur.source?.kind === "walls" ? null : cur.source?.animId;
    const anim = withPath && api && animId ? foundry.utils.deepClone(api.getAnimation(animId, scene)) : null;
    const carriers = wallsOf(id, scene);
    const kept = carriers.map(w => ({_id: w.id, value: carried(w)}));
    const gone = withWalls ? carriers.map(w => w.toObject()) : [];
    await write(scene, {[id]: DEL()});
    if ( anim ) await api.deleteAnimation(animId, {scene});
    if ( withWalls && gone.length ) await scene.deleteEmbeddedDocuments("Wall", gone.map(w => w._id), {[NO_HISTORY]: true});
    else if ( carriers.length ) await setCarried(scene, carriers.map(w => ({_id: w.id, value: null})));
    remember(loc("KPE.Undo.RemoveWall", {name: cur.name ?? ""}), async () => {
      if ( anim && !api.getAnimation(animId, scene) ) await api.createAnimation(anim, {scene});
      await write(scene, {[id]: cur});
      const missing = gone.filter(w => !scene.walls.has(w._id));
      if ( missing.length ) await scene.createEmbeddedDocuments("Wall", missing, {[NO_HISTORY]: true, keepId: true});
      if ( !withWalls ) await setCarried(scene, kept);
    }, scene);
    return true;
  },

  /** Select an effect's walls on the map (switching to the Walls layer). */
  select(id, {scene}={}) {
    scene = sceneOf(scene);
    if ( scene !== canvas.scene ) return 0;
    const docs = wallsOf(id, scene);
    if ( !docs.length ) return 0;
    if ( !canvas.walls?.active ) canvas.walls?.activate();
    canvas.walls?.releaseAll?.();
    for ( const d of docs ) d.object?.control({releaseOthers: false});
    return docs.length;
  },

  /**
   * Draw a new wall in a style along a new animator path (the animator's tools); it shows as soon as the path does.
   * @param {string|object} presetRef
   * @param {object} [options]
   * @param {string} [options.tool="pen"]   pen, freehand, rect, ellipse, polygon, figure8, spiral, wave
   */
  async draw(presetRef, {tool="pen", scene}={}) {
    scene = sceneOf(scene);
    const api = kaa();
    if ( !api ) {
      ui.notifications.warn("KPE.Warn.WallsNeedAnimator", {localize: true});
      return null;
    }
    const preset = Library.get("walls", presetRef) ?? Library.get("walls", "builtin-wall-of-fire");
    const anim = await api.createAnimation({name: preset.name, color: preset.look.palette[2], tokens: [], steps: []}, {scene});
    if ( !anim ) return null;
    const wall = await this.create({preset, source: {animId: anim.id}}, {scene, record: false});
    remember(loc("KPE.Undo.CreateWall", {name: wall.name}), async () => {
      await write(scene, {[wall.id]: DEL()});
      if ( api.getAnimation(anim.id, scene) ) await api.deleteAnimation(anim.id, {scene});
    }, scene);
    api.draw(anim.id, tool);
    ui.notifications.info("KPE.Info.DrawWall", {localize: true});
    return wall;
  },

  /** Put an effect along an existing animator path (the infinity sign of an animation, a token's route…). */
  attach(presetRef, animId, {scene}={}) {
    const preset = Library.get("walls", presetRef) ?? Library.get("walls", "builtin-wall-of-fire");
    return this.create({preset, source: {animId}}, {scene});
  }
};
