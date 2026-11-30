// Kostis's Particle Effects — entry point. Part of the Kostis's Flying Paths family (requires the hub module).

import {ANIMATOR_ID, DEL, FLAG_AURAS, FLAG_EMITTERS, FLAG_PARTICLE, FLAG_SPAWN, FLAG_WALLS, FLAG_WALL_EFFECT, HUB_ID, MODULE_ID, NO_HISTORY,
  SOCKET} from "./const.js";
import {Library} from "./library.js";
import {ParticleTokens} from "./tokens.js";
import {Auras, normalizeAura} from "./auras.js";
import {Emitters} from "./emitters.js";
import {Caster, Janitor} from "./caster.js";
import {LiveTextures, bake, clearTextureCaches} from "./textures.js";
import {ParticleStudio} from "./studio.js";
import {registerTools} from "./tools.js";
import {registerManual} from "./manual.js";
import {State} from "./state.js";
import {KINDS} from "./shader.js";
import {ParticleManager} from "./manager.js";
import {EffectWallBlocks, EffectWalls, sceneWalls} from "./effect-walls.js";
import {Walls} from "./walls-api.js";
import {WallManager} from "./wall-manager.js";
import {REPLACE, copies, recreate, remember, removeTokens, restore, snapshot} from "./undo.js";
import {playerCast, playerRestore, playerScene, playerSpawn} from "./relay-checks.js";
import {SETTING_ACTOR, repairParticleActor} from "./ownership.js";
import {ParticleDisplay} from "./display.js";
import {FLAG_OBSTACLE, ParticleObstacles} from "./obstacles.js";
import {WallPainter, WallShapeTool, addWallConfigField, addWallControls} from "./wall-tools.js";
import {tokenDocs} from "./selection.js";
import {refreshSoon, showCounts, showView} from "./window-ui.js";
import {onDropCanvasData} from "./drop.js";
import {registerDnd5e} from "./dnd5e.js";
import {SETTING_SNAP} from "./snap.js";
import {SETTING_PLACE_SNAP} from "./tools.js";
import {PERM, assertCan, can, canAny, registerPermissions} from "./perms.js";
import {SETTING_CALM, prefersCalm} from "./calm.js";
import {onHotbarDrop} from "./share.js";
import {loc, localized} from "./i18n.js";

/** Resolve token references (tokens, documents, ids) on the viewed scene. */
const docsOf = tokens => tokenDocs(tokens);

/** Change tokens' flags (only those this user may change), recording an undo step. */
async function changeTokens(docs, changesFor, label) {
  const allowed = docs.filter(d => d.canUserModify(game.user, "update"));
  if ( allowed.length < docs.length ) ui.notifications.warn("KPE.Warn.CannotModify", {localize: true});
  if ( !allowed.length ) return;
  const byScene = new Map();
  for ( const d of allowed ) byScene.set(d.parent, [...(byScene.get(d.parent) ?? []), d]);
  for ( const [scene, list] of byScene ) {
    const before = snapshot(list);
    await scene.updateEmbeddedDocuments("Token", list.map(d => ({_id: d.id, ...changesFor(d)})), {[NO_HISTORY]: true});
    remember(label, () => restore(scene, before), scene);
  }
}

const api = {
  KINDS,
  library: Library,
  particles: () => Library.all("particles"),
  emitters: () => Library.all("emitters"),
  effects: () => Library.all("effects"),
  /** The Particle Effects window, on one of its views (the last one used when none is given): library, scene, walls. */
  openWindow: ({view, ...options}={}) => showView(view, options),
  /** The window's studio view. */
  openStudio: options => showView("library", options),
  /** Its view of every particle on the scene (optionally focused on some tokens, on a tab). */
  openManager: options => showView("scene", options),
  /** Its view of every effect wall on the scene. */
  openWalls: options => showView("walls", options),
  /**
   * Effect walls: looks painted along animator paths.
   * @example KPE.walls.draw("Wall of fire", {tool: "freehand"})
   * @example KPE.walls.attach("Fire trail", animationId)
   */
  walls: Walls,

  /**
   * Spawn particle tokens at one or more points.
   * @param {string|object} preset          Particle id, name or data
   * @param {{x,y}|{x,y}[]} points
   * @param {object} [options]              size, elevation, disposition, emitters, name
   * @example KPE.spawn("Fireball", {x: 1200, y: 800})
   */
  spawn: async (preset, points, options={}) => {
    const scene = options.sceneId ? game.scenes.get(options.sceneId) : canvas.scene;
    const ids = await ParticleTokens.spawn(preset, {...options, centers: Array.isArray(points) ? points : [points]});
    if ( ids?.length ) remember(loc("KPE.Undo.Place", {count: ids.length}), () => ParticleTokens.despawn(ids, {sceneId: scene?.id}), scene);
    return ids;
  },

  /**
   * Pick an item for its map tool and switch to that tool (what a macro made from a studio card does): a particle for
   * the Place tool, an emitter for the Emitter tool, a wall style for drawing walls (GM).
   * @example KPE.use("particles", "builtin-frost-orb")
   */
  use: (tab, ref) => {
    const item = Library.get(tab, ref);
    if ( !item ) return ui.notifications.warn(loc("KPE.Share.Missing", {name: ref}));
    const tool = {particles: "kpePlace", emitters: "kpeEmitter", walls: "kpeWallShape", effects: "kpeCast"}[tab];
    if ( tab === "walls" ) return game.user.isGM ? WallShapeTool.start(item.id, "points") : null;
    State.select(tab, item.id);
    if ( tool ) game.modules.get(HUB_ID)?.api?.activateTool(tool);
  },

  /** Remove particle tokens (every particle on the viewed scene when no tokens are given). */
  despawn: async tokens => {
    const scene = canvas.scene;
    const docs = tokens ? docsOf(tokens) : scene?.tokens.filter(t => t.getFlag(MODULE_ID, FLAG_PARTICLE)) ?? [];
    const saved = copies(docs.filter(d => d.getFlag(MODULE_ID, FLAG_PARTICLE)));
    const n = await ParticleTokens.despawn(docs.map(d => d.id));
    if ( n && saved.length ) remember(loc("KPE.Undo.Remove", {count: saved.length}), () => recreate(scene, saved), scene);
    return n;
  },

  /**
   * Cast an effect from a token at the current targets.
   * @example KPE.cast("Magic missile")   // from the selected token at your targets
   */
  cast: async (effect, options) => {
    const scene = canvas.scene;
    const res = await Caster.cast(effect, options);
    if ( res?.tokens?.length ) {
      const name = Library.get("effects", effect)?.name ?? "";
      remember(loc("KPE.Undo.Cast", {name}), () => ParticleTokens.despawn(res.tokens, {sceneId: scene.id}), scene);
    }
    return res;
  },

  /** Draw a particle look around tokens. Returns the aura id. */
  attachAura: async (tokens, preset, {scale=1, below=true, alpha=1, spin=0, id}={}) => {
    const p = Library.get("particles", preset);
    if ( !p ) return null;
    const key = id ?? foundry.utils.randomID(8);
    await changeTokens(docsOf(tokens), () => ({flags: {[MODULE_ID]: {[FLAG_AURAS]: {[key]: {preset: p, scale, below, alpha, spin}}}}}),
      loc("KPE.Undo.AddAura", {name: p.name}));
    return key;
  },
  removeAuras: (tokens, id) => changeTokens(docsOf(tokens),
    () => ({flags: {[MODULE_ID]: id ? {[FLAG_AURAS]: {[id]: DEL()}} : {[FLAG_AURAS]: DEL()}}}), loc("KPE.Undo.RemoveAuras")),

  /** Attach an emitter to tokens (it follows them, animator motion included). Returns the emitter id. */
  addEmitter: async (tokens, emitter, {id}={}) => {
    const e = Library.get("emitters", emitter);
    if ( !e ) return null;
    const key = id ?? foundry.utils.randomID(8);
    await changeTokens(docsOf(tokens), () => ({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: {[key]: {emitter: e}}}}}), loc("KPE.Undo.AddEmitter", {name: e.name}));
    return key;
  },
  removeEmitters: (tokens, id) => changeTokens(docsOf(tokens),
    () => ({flags: {[MODULE_ID]: id ? {[FLAG_EMITTERS]: {[id]: DEL()}} : {[FLAG_EMITTERS]: DEL()}}}), loc("KPE.Undo.RemoveEmitters")),

  /** A fixed emitter on the scene (GM). */
  placeEmitter: async (point, emitter, {elevation=0, scene}={}) => {
    scene ??= canvas.scene;
    const e = Library.get("emitters", emitter);
    if ( !e || !scene ) return null;
    const id = foundry.utils.randomID(8);
    await scene.update({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: {[id]: {emitter: e, x: point.x, y: point.y, elevation}}}}}, {render: false});
    remember(loc("KPE.Undo.PlaceEmitter", {name: e.name}), () => scene.update({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: {[id]: DEL()}}}}, {render: false}), scene);
    return id;
  },
  removeSceneEmitter: async (id, {scene}={}) => {
    scene ??= canvas.scene;
    const saved = foundry.utils.deepClone(scene?.getFlag(MODULE_ID, FLAG_EMITTERS)?.[id]);
    if ( !saved ) return;
    await scene.update({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: {[id]: DEL()}}}}, {render: false});
    remember(loc("KPE.Undo.RemoveEmitter"), () => scene.update({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: {[id]: saved}}}}, {render: false}), scene);
  },

  /** Play a one-off burst at a point for everyone. */
  burst: (emitter, point, options) => Emitters.burst(emitter, point, options),

  /** Remove every particle, aura and emitter this module put on a scene. */
  clearScene: async ({scene, confirm=false}={}) => {
    scene ??= canvas.scene;
    if ( !scene ) return;
    if ( confirm ) {
      const ok = await foundry.applications.api.DialogV2.confirm({window: {title: loc("KPE.Undo.Clear")},
        content: `<p>${loc("KPE.Dialog.ClearScene")}</p>`});
      if ( !ok ) return;
    }
    const particles = scene.tokens.filter(t => t.getFlag(MODULE_ID, FLAG_PARTICLE));
    const decorated = scene.tokens.filter(t => !t.getFlag(MODULE_ID, FLAG_PARTICLE) && (t.getFlag(MODULE_ID, FLAG_AURAS) || t.getFlag(MODULE_ID, FLAG_EMITTERS)));
    const savedParticles = copies(particles);
    const savedDecor = snapshot(decorated);
    const savedEmitters = foundry.utils.deepClone(scene.getFlag(MODULE_ID, FLAG_EMITTERS) ?? null);
    if ( particles.length ) await removeTokens(scene, particles.map(t => t.id));
    if ( decorated.length ) {
      await scene.updateEmbeddedDocuments("Token", decorated.map(t => ({_id: t.id, flags: {[MODULE_ID]: {[FLAG_AURAS]: DEL(), [FLAG_EMITTERS]: DEL()}}})),
        {[NO_HISTORY]: true});
    }
    if ( savedEmitters ) await scene.update({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: DEL()}}}, {render: false});
    if ( particles.length || decorated.length || savedEmitters ) {
      remember(loc("KPE.Undo.Clear"), async () => {
        await recreate(scene, savedParticles);
        await restore(scene, savedDecor);
        if ( savedEmitters ) await scene.update({flags: {[MODULE_ID]: {[FLAG_EMITTERS]: REPLACE(savedEmitters)}}}, {render: false});
      }, scene);
    }
  },

  /** Make sure a look exists as an image file; returns its path. */
  bake: preset => bake(Library.get("particles", preset)),
  /** Bring a scene's obstacle walls in line with its particles now (the active GM keeps them in step anyway). */
  syncObstacles: scene => ParticleObstacles.sync(scene ?? canvas.scene),
  state: State
};

/* -------------------------------------------- */
/*  Init                                        */
/* -------------------------------------------- */

Hooks.once("init", () => {
  game.modules.get(MODULE_ID).api = api;
  globalThis.KPE = api;

  game.settings.register(MODULE_ID, "library", {scope: "world", config: false, type: Object, default: {}});
  // The shared actor particle tokens are linked to, so each can have its own owners
  game.settings.register(MODULE_ID, SETTING_ACTOR, {scope: "world", config: false, type: String, default: ""});
  game.settings.register(MODULE_ID, "playersCanCast", {
    name: "KPE.Settings.PlayersCanCast.Name", hint: "KPE.Settings.PlayersCanCast.Hint",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => ui.controls?.render({reset: true})
  });
  game.settings.register(MODULE_ID, "animate", {
    name: "KPE.Settings.Animate.Name", hint: "KPE.Settings.Animate.Hint",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => ParticleTokens.applyAll()
  });
  game.settings.register(MODULE_ID, "fps", {
    name: "KPE.Settings.Fps.Name", hint: "KPE.Settings.Fps.Hint",
    scope: "client", config: true, type: Number, default: 30,
    range: {min: 5, max: 60, step: 5},
    onChange: v => { LiveTextures.fps = v; }
  });
  game.settings.register(MODULE_ID, "quality", {
    name: "KPE.Settings.Quality.Name", hint: "KPE.Settings.Quality.Hint",
    scope: "client", config: true, type: Number, default: 1,
    choices: {0.5: "KPE.Settings.Quality.Low", 1: "KPE.Settings.Quality.Normal", 1.5: "KPE.Settings.Quality.High"},
    onChange: v => {
      LiveTextures.quality = Number(v) || 1;
      // (Looks on the map take the new quality now)
      if ( canvas?.ready ) {
        ParticleTokens.applyAll();
        Auras.syncAll();
      }
    }
  });
  game.settings.register(MODULE_ID, SETTING_CALM, {
    name: "KPE.Settings.Calm.Name", hint: "KPE.Settings.Calm.Hint",
    scope: "client", config: true, type: Boolean, default: prefersCalm(),
    onChange: () => {
      if ( !canvas?.ready ) return;
      ParticleTokens.applyAll();
      Auras.syncAll();
      EffectWalls.clear();
      EffectWalls.sync();
    }
  });
  game.settings.register(MODULE_ID, "emitters", {
    name: "KPE.Settings.Emitters.Name", hint: "KPE.Settings.Emitters.Hint",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => {
      Emitters.sync();
      EffectWalls.sync();
    }
  });
  // The map tools' guide switches (this browser): points snap to walls and the grid; places to the middle of a square
  game.settings.register(MODULE_ID, SETTING_SNAP, {scope: "client", config: false, type: Boolean, default: true});
  game.settings.register(MODULE_ID, SETTING_PLACE_SNAP, {scope: "client", config: false, type: Boolean, default: false});
  // dnd5e: using an item plays its effect
  registerDnd5e();
  game.keybindings.register(MODULE_ID, "openStudio", {
    name: "KPE.Keybindings.OpenStudio", editable: [],
    onDown: () => {
      showView("library");
      return true;
    }
  });
  foundry.applications.handlebars.loadTemplates([`modules/${MODULE_ID}/templates/studio.hbs`,
    `modules/${MODULE_ID}/templates/manager.hbs`, `modules/${MODULE_ID}/templates/walls.hbs`,
    `modules/${MODULE_ID}/templates/wall-editor.hbs`, `modules/${MODULE_ID}/templates/outline-tools.hbs`,
    `modules/${MODULE_ID}/templates/collision-tools.hbs`, `modules/${MODULE_ID}/templates/views.hbs`, `modules/${MODULE_ID}/templates/help.hbs`]);
});

Hooks.once("kostisFlyingPaths.register", kfp => {
  kfp.registerSubmodule({
    id: MODULE_ID,
    open: () => showView("library"),
    // (Players only while they may cast: otherwise there is nothing they can do in it)
    canOpen: () => canAny(),
    actions: localized([
      {label: "KPE.View.Scene", icon: "fa-solid fa-list-check", run: () => showView("scene")},
      {label: "KPE.View.Walls", icon: "fa-solid fa-road-barrier", visible: () => game.user.isGM, run: () => showView("walls")},
      {label: "KPE.Common.Effects", icon: "fa-solid fa-wand-magic-sparkles", run: () => showView("library", {tab: "effects"})},
      {label: "KPE.Common.Emitters", icon: "fa-solid fa-fire-flame-curved", run: () => showView("library", {tab: "emitters"})}
    ])
  });
  registerTools(kfp);
  // Its chapter of the family's guide (a hub without the guide has no register)
  registerManual(kfp);

  // GM side of player requests: what the GM allows them (Permissions), on the scene the player is viewing, within limits
  registerPermissions(kfp);
  const check = (user, id) => assertCan(user, id);
  kfp.relay.register(`${MODULE_ID}.spawn`, (payload, user) => {
    check(user, PERM.place);
    playerScene(payload?.sceneId, user);
    return ParticleTokens.spawnLocal(playerSpawn(payload, user), user);
  });
  kfp.relay.register(`${MODULE_ID}.despawn`, async ({ids, sceneId}, user) => {
    check(user, PERM.place);
    const scene = playerScene(sceneId, user);
    // Players remove the particles they made, or control
    const mine = (Array.isArray(ids) ? ids : []).filter(id => {
      const doc = scene.tokens.get(id);
      const p = doc?.getFlag(MODULE_ID, FLAG_PARTICLE);
      return p && (user.isGM || (p.by === user.id) || (!!doc.actorId && doc.testUserPermission(user, "OWNER")));
    });
    if ( mine.length ) await scene.deleteEmbeddedDocuments("Token", mine, {[NO_HISTORY]: true, [MODULE_ID]: {despawn: true}});
    return mine.length;
  });
  kfp.relay.register(`${MODULE_ID}.restore`, async ({sceneId, data}, user) => {
    check(user, PERM.place);
    const scene = playerScene(sceneId, user);
    const back = playerRestore(scene, data, user);
    if ( back.length ) await scene.createEmbeddedDocuments("Token", back, {[NO_HISTORY]: true, keepId: true});
    return back.length;
  });
  kfp.relay.register(`${MODULE_ID}.cast`, (payload, user) => {
    check(user, PERM.cast);
    const scene = playerScene(payload?.sceneId, user);
    const caster = payload.casterId ? scene.tokens.get(payload.casterId) : null;
    if ( caster && !user.isGM && !caster.testUserPermission(user, "OWNER") ) throw new Error(loc("KPE.Error.OwnTokens"));
    return Caster.castLocal(playerCast(payload, user), user);
  });
  kfp.relay.register(`${MODULE_ID}.bake`, ({preset}, user) => {
    if ( !can(user, PERM.place) && !can(user, PERM.cast) && !can(user, PERM.library) ) check(user, PERM.place);
    return bake(preset);
  });
  // Saving designs to the library (a world setting: only the GM can write it). Checked here: who may, and whose it is
  kfp.relay.register(`${MODULE_ID}.library`, ({op, type, data, id, copy}, user) => Library.write(op, {type, data, id, copy}, user));
});

/* -------------------------------------------- */
/*  Double-click and Token HUD                  */
/* -------------------------------------------- */

/** Particles have no actor: double-click opens the manager instead of Foundry's "no actor" warning. */
function patchDoubleClick() {
  const proto = foundry.canvas.placeables.Token.prototype;
  const handle = function(wrapped, user, event) {
    if ( this.document?.getFlag(MODULE_ID, FLAG_PARTICLE) && !this.isPreview ) {
      if ( this.layer?.active ) showView("scene", {tokens: [this.id]});
      return false;
    }
    return wrapped(user, event);
  };
  if ( globalThis.libWrapper && game.modules.get("lib-wrapper")?.active ) {
    libWrapper.register(MODULE_ID, "foundry.canvas.placeables.Token.prototype._canView", function(wrapped, ...args) {
      return handle.call(this, wrapped, ...args);
    }, "MIXED");
  } else {
    const original = proto._canView;
    proto._canView = function(...args) {
      return handle.call(this, (...a) => original.apply(this, a), ...args);
    };
  }
}

Hooks.on("renderTokenHUD", (hud, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  const doc = hud.object?.document;
  if ( !root || !doc ) return;
  const decorated = doc.getFlag(MODULE_ID, FLAG_PARTICLE) || doc.getFlag(MODULE_ID, FLAG_AURAS) || doc.getFlag(MODULE_ID, FLAG_EMITTERS);
  if ( !decorated || !can(game.user, PERM.place) ) return;
  const col = root.querySelector(".col.left") ?? root.querySelector(".col.right");
  if ( !col || col.querySelector(".kpe-hud-btn") ) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "control-icon kpe-hud-btn";
  btn.dataset.tooltip = loc("KPE.Hud.Open");
  btn.innerHTML = '<i class="fa-solid fa-wand-sparkles" inert></i>';
  btn.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    showView("scene", {tokens: [doc.id]});
  });
  col.appendChild(btn);
});

// Tokens capture their double-click check when they are drawn, and the first scene is drawn before "ready"
Hooks.once("setup", () => {
  patchDoubleClick();
  ParticleDisplay.patch();
});

// Behind other tokens, seen through walls: settled after Foundry has refreshed the token
Hooks.on("refreshToken", token => ParticleDisplay.refresh(token));

// dnd5e: particles are linked to an NPC actor, so its rules made them block creatures that move through their space
// (and be blocked by them). Effects take up no space.
const isParticle = doc => !!doc?.getFlag?.(MODULE_ID, FLAG_PARTICLE);
for ( const hook of ["dnd5e.determineOccupiedGridSpaceBlocking", "dnd5e.determineOccupiedGridSpaceDifficult"] ) {
  Hooks.on(hook, (_space, token, _options, found) => {
    if ( !(found instanceof Set) ) return;
    if ( isParticle(token?.document) ) return found.clear();
    for ( const t of [...found] ) if ( isParticle(t?.document) ) found.delete(t);
  });
}

Hooks.once("ready", () => {
  repairParticleActor().catch(err => console.error(`${MODULE_ID} | particle actor`, err));
  // Obstacle walls follow particles while animator paths play them (once a second: each move is a wall update that
  // every client works lighting and vision out again for)
  setInterval(() => ParticleObstacles.follow(), ParticleObstacles.FOLLOW_MS);
  // Walls that finished growing (or changed) while no GM was here, and obstacles that moved meanwhile
  for ( const scene of game.scenes ) {
    EffectWallBlocks.sync(scene);
    ParticleObstacles.sync(scene);
    Walls.prune(scene).catch(err => console.error(`${MODULE_ID} | effect walls`, err));
  }
  // The active GM left and this GM is the active one now: it takes over keeping the real walls (once, not on every
  // player who connects)
  let wasActive = !!game.users.activeGM?.isSelf;
  Hooks.on("userConnected", () => {
    const active = !!game.users.activeGM?.isSelf;
    const tookOver = active && !wasActive;
    wasActive = active;
    if ( !tookOver ) return;
    for ( const scene of game.scenes ) {
      EffectWallBlocks.schedule(scene);
      ParticleObstacles.schedule(scene);
    }
  });
  LiveTextures.fps = game.settings.get(MODULE_ID, "fps");
  LiveTextures.quality = Number(game.settings.get(MODULE_ID, "quality")) || 1;
  // (Foundry's server adds who sent it)
  game.socket.on(SOCKET, (msg, userId) => Emitters.onSocket(msg, userId));
  if ( !game.modules.get(HUB_ID)?.active ) ui.notifications.error("KPE.Error.NoHub", {localize: true, permanent: true});
});

/* -------------------------------------------- */
/*  Canvas & documents                          */
/* -------------------------------------------- */

const touches = changed => foundry.utils.hasProperty(changed, `flags.${MODULE_ID}`);

Hooks.on("canvasReady", () => {
  ParticleTokens.applyAll();
  Auras.syncAll();
  Emitters.sync();
  EffectWalls.sync();
  EffectWallBlocks.sync();
  Janitor.start();
});

let zoomStep = null;
const zoomed = foundry.utils.debounce(() => {
  const z = LiveTextures.zoom();
  if ( z === zoomStep ) return;
  zoomStep = z;
  ParticleTokens.applyAll();
  Auras.syncAll();
}, 400);
Hooks.on("canvasPan", () => zoomed());

Hooks.on("canvasTearDown", () => {
  EffectWalls.clear();
  Emitters.clear();
  Auras.clear();
  ParticleTokens.clear();
});

// The shared textures go once nothing on the map can draw them any more (the tokens and their looks are gone)
Hooks.on("tearDownPrimaryCanvasGroup", () => clearTextureCaches());

Hooks.on("drawToken", token => {
  ParticleTokens.apply(token);
  // Drag previews share the real token's id: auras stay with the real one
  if ( !token.isPreview ) Auras.sync(token);
});

Hooks.on("destroyToken", token => {
  ParticleTokens.forget(token);
  ParticleDisplay.forget(token);
  if ( !token.isPreview ) Auras.forget(token.id);
});

Hooks.on("updateToken", (doc, changed) => {
  const resized = ("width" in changed) || ("height" in changed);
  if ( (touches(changed) || resized) && doc.object && (doc.parent === canvas.scene) ) {
    ParticleTokens.apply(doc.object);
    Auras.sync(doc.object);
    // (Emitters take their colours from the look and fill the token: a new look or size restarts them)
    Emitters.sync();
    if ( touches(changed) ) {
      // Foundry redraws nothing for a change of flags: drawing order and who sees it may have changed
      doc.object.renderFlags.set({refreshState: true, refreshVisibility: true});
    }
  }
  if ( foundry.utils.hasProperty(changed, `flags.${ANIMATOR_ID}`) ) Janitor.onUpdateToken(doc, changed);
});

Hooks.on("createToken", doc => {
  if ( (doc.parent === canvas.scene) && doc.getFlag(MODULE_ID, FLAG_EMITTERS) ) setTimeout(() => Emitters.sync(), 0);
  if ( doc.getFlag(MODULE_ID, FLAG_PARTICLE) ) ParticleObstacles.schedule(doc.parent);
});

Hooks.on("deleteToken", (doc, options) => {
  Janitor.onDeleteToken(doc, options);
  if ( (doc.parent === canvas.scene) && doc.getFlag(MODULE_ID, FLAG_EMITTERS) ) Emitters.sync();
  if ( doc.getFlag(MODULE_ID, FLAG_PARTICLE) ) ParticleObstacles.schedule(doc.parent);
});

// Obstacles follow their particles: where they are, how big, turned, their shape and what they stop
// (Hidden ones stop nothing; who controls it decides the players' limits)
const SHAPE_KEYS = ["x", "y", "width", "height", "rotation", "lockRotation", "texture", "level", "hidden", "delta", "ownership"];
Hooks.on("updateToken", (doc, changed) => {
  // (A token that stopped being a particle may still have walls to take away)
  if ( touches(changed) ) return ParticleObstacles.schedule(doc.parent);
  if ( doc.getFlag(MODULE_ID, FLAG_PARTICLE) && SHAPE_KEYS.some(k => k in changed) ) ParticleObstacles.schedule(doc.parent);
});

// Studio cards dragged onto the map are used there; onto the hotbar, they become macros
Hooks.on("dropCanvasData", onDropCanvasData);
Hooks.on("hotbarDrop", onHotbarDrop);

// Effects on Foundry's walls: tools in the Walls controls, a field in each wall's settings, and the walls you draw
// while painting get the effect
Hooks.on("getSceneControlButtons", controls => addWallControls(controls));
Hooks.on("renderWallConfig", (app, element) => addWallConfigField(app, element));
Hooks.on("preCreateWall", (doc, data, options, userId) => WallPainter.onPreCreate(doc, data, options, userId));

// Effect walls follow their walls or animator paths: redraw when the walls or the paths change. Real walls are kept in
// step on every scene (a GM may change walls on a scene the active GM isn't looking at).
const wallsShownNow = foundry.utils.debounce(() => {
  const anims = pendingAnims;
  pendingAnims = undefined;
  EffectWalls.sync(anims ? {anims} : {});
  WallManager.instance?.render();
}, 120);
/** Walls to redraw: all of them (undefined), or only those along these animations. */
let pendingAnims;
const wallsShown = () => {
  pendingAnims = null;
  wallsShownNow();
};
wallsShown.only = anims => {
  if ( pendingAnims !== null ) pendingAnims = new Set([...(pendingAnims ?? []), ...anims]);
  wallsShownNow();
};

// A wall that carries an effect (or did) was made, moved, opened or removed
const carries = (doc, changed) => !!doc.getFlag?.(MODULE_ID, FLAG_WALL_EFFECT)
  || (changed && foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.${FLAG_WALL_EFFECT}`));
for ( const hook of ["createWall", "updateWall", "deleteWall"] ) {
  Hooks.on(hook, (doc, changed) => {
    if ( (doc.parent === canvas.scene) && carries(doc, hook === "updateWall" ? changed : null) ) wallsShown();
  });
}

// The module's own walls (obstacles, effect walls that block) changed or deleted by hand (or by Clear Walls): put right
const repairWall = (doc, options) => {
  if ( options?.[NO_HISTORY] ) return;
  if ( doc.getFlag?.(MODULE_ID, FLAG_OBSTACLE) ) ParticleObstacles.repair(doc);
  if ( doc.getFlag?.(MODULE_ID, "effectWall") ) EffectWallBlocks.repair(doc);
};
Hooks.on("updateWall", (doc, _changed, options) => repairWall(doc, options));
Hooks.on("deleteWall", (doc, options) => repairWall(doc, options));
// (Foundry's own Ctrl+Z bringing back a deleted one, which was put back already: the extra goes)
Hooks.on("createWall", (doc, options) => repairWall(doc, options));

/** The animations an update changed (ids), or null when it changed none. */
function changedAnimations(changed) {
  const anims = foundry.utils.getProperty(changed, `flags.${ANIMATOR_ID}.animations`);
  if ( !anims || (typeof anims !== "object") ) return null;
  return new Set(Object.keys(anims).map(k => k.replace(/^-=/, "")));
}

Hooks.on("updateScene", (scene, changed) => {
  const ownWalls = foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.${FLAG_WALLS}`);
  // (Animator writes are frequent (patrol walks, casts): only walls along the animations that changed care)
  const anims = changedAnimations(changed);
  const along = anims && sceneWalls(scene).some(w => (w.source.kind === "path") && anims.has(w.source.animId));
  if ( ownWalls || along ) EffectWallBlocks.schedule(scene);
  if ( scene !== canvas.scene ) return;
  if ( touches(changed) ) Emitters.sync();
  if ( ownWalls ) wallsShown();
  else if ( along ) wallsShown.only(anims);
});
// (Viewing another level redraws the canvas: canvasReady syncs the walls on show)

// The studio shows how many tokens are selected and targeted; the manager follows the canvas selection
const refreshStudio = foundry.utils.debounce(() => refreshSoon(ParticleStudio.instance), 150);
const refreshManager = foundry.utils.debounce(() => refreshSoon(ParticleManager.instance), 120);
const managerSelection = foundry.utils.debounce(() => ParticleManager.instance?.onCanvasControl(), 80);
// (The counts are shown in place; the Cast tool's guide names the caster and how many targets)
const showAllCounts = () => {
  showCounts(ParticleStudio.instance);
  showCounts(ParticleManager.instance);
  game.modules.get(HUB_ID)?.api?.guide?.refresh?.();
};
Hooks.on("controlToken", () => {
  showAllCounts();
  managerSelection();
});
// (Every user's targeting reaches every client: only this user's own counts)
Hooks.on("targetToken", user => {
  if ( user === game.user ) showAllCounts();
});
// The manager lists particles and tokens wearing auras or emitters: only changes it shows redraw it
const LISTED_KEYS = ["name", "width", "height", "hidden", "texture", "rotation", "elevation", "flags", "delta", "ownership"];
const listed = doc => !!(doc.getFlag(MODULE_ID, FLAG_PARTICLE) || doc.getFlag(MODULE_ID, FLAG_AURAS) || doc.getFlag(MODULE_ID, FLAG_EMITTERS));
for ( const hook of ["createToken", "deleteToken"] ) {
  Hooks.on(hook, doc => {
    if ( (doc.parent === canvas.scene) && listed(doc) ) refreshManager();
  });
}
Hooks.on("updateToken", (doc, changed) => {
  if ( (doc.parent === canvas.scene) && (listed(doc) || touches(changed)) && LISTED_KEYS.some(k => k in changed) ) refreshManager();
});
Hooks.on(`${ANIMATOR_ID}.started`, refreshManager);
Hooks.on(`${ANIMATOR_ID}.stopped`, refreshManager);
Hooks.on("kostisFlyingPaths.history", () => {
  refreshManager();
  refreshStudio();
  WallManager.instance?.render();
});
Hooks.on("canvasReady", () => {
  ParticleManager.instance?.select([]);
  WallManager.instance?.render();
});

export {api, normalizeAura, FLAG_SPAWN};
