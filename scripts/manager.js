// The Particle Manager: every particle on the scene (and every token wearing an aura or an emitter) in one list,
// with a full editor for the selection: its look (edited live on the map), token settings and light, attached
// auras and emitters, its animator motion, and how long it lasts.

import {ANIMATOR_ID, DEL, FLAG_AURAS, FLAG_EMITTERS, FLAG_PARTICLE, FLAG_SPAWN, HUB_ID, MODULE_ID,
  NO_HISTORY, animatorApi} from "./const.js";
import {KINDS} from "./shader.js";
import {LIGHT_ANIMATIONS, LIGHT_ANIMATION_LABELS, LOOK_FIELDS, PALETTE_LABELS, PALETTE_PRESETS, TOKEN_LAYERS, TOKEN_SEEN, normalizePreset} from "./presets.js";
import {normalizeAura} from "./auras.js";
import {Library} from "./library.js";
import {ParticleTokens} from "./tokens.js";
import {bake, thumbnail} from "./textures.js";
import {Preview} from "./preview.js";
import {selectTokens, selectedTokens} from "./selection.js";
import {CONTROL_MODES, controlOf, setControl} from "./ownership.js";
import {PLACE, copies, recreate, remember, removeTokens, restore, snapshot} from "./undo.js";
import {MoldControls, outlineToolsContext} from "./outline-editor.js";
import {particleToSeal} from "./seal.js";
import {centreUpdate, frameOf, toWorld} from "./shape-frame.js";
import {CollisionControls} from "./collision-editor.js";
import {saveCollision} from "./collision-tool.js";
import {PLAYER_COLLISION, isPlayerOwned, overPlayerLimits} from "./obstacles.js";
import {lineSegments, normalizeCollision} from "./collision.js";
import {LOOK_GROUPS, VIEW_ACTIONS, WindowView, closeForMapWork, fmt, help, registerView, selectOptions, viewsContext} from "./window-ui.js";
import {hasGuide} from "./manual.js";
import {loc, localized} from "./i18n.js";

/** Token fields each setting changes (for undo). */
const TOKEN_FIELDS = {
  size: ["width", "height", "x", "y"], lightRadius: ["light"], lightAlpha: ["light"], lightColor: ["light"], lightAnimation: ["light"],
  // (Kept in the particle's own flag, which every snapshot holds)
  layer: [], seen: []
};
/** What each token setting is called in its undo step ("Change size"). */
const FIELD_NAMES = localized({size: "KPE.Manager.Field.size", alpha: "KPE.Manager.Field.alpha", elevation: "KPE.Manager.Field.elevation",
  rotation: "KPE.Manager.Field.rotation", lockRotation: "KPE.Manager.Field.lockRotation", disposition: "KPE.Manager.Field.disposition",
  hidden: "KPE.Manager.Field.hidden", name: "KPE.Manager.Field.name", lightRadius: "KPE.Manager.Field.lightRadius",
  lightAlpha: "KPE.Manager.Field.lightAlpha", lightColor: "KPE.Manager.Field.lightColor", lightAnimation: "KPE.Manager.Field.lightAnimation",
  layer: "KPE.Manager.Field.layer", seen: "KPE.Manager.Field.seen"});
/** Token settings that live in a particle's preset. */
const PRESET_TOKEN_KEYS = ["layer", "seen"];

/** A look for one particle: the look's own, with the particle's own settings (drawing order, who sees it, collision). */
function lookFor(preset, doc) {
  const own = normalizePreset(doc.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset ?? {});
  return normalizePreset({...preset, collision: own.collision,
    token: {...preset.token, ...Object.fromEntries(PRESET_TOKEN_KEYS.map(k => [k, own.token[k]]))}});
}

const {ApplicationV2, HandlebarsApplicationMixin, DialogV2} = foundry.applications.api;

const FILTERS = localized({
  all: {label: "KPE.Manager.Filter.All", icon: "fa-solid fa-layer-group"},
  particles: {label: "KPE.Manager.Filter.Particles", icon: "fa-solid fa-circle-nodes"},
  decorated: {label: "KPE.Manager.Filter.Decorated", icon: "fa-solid fa-sun"},
  moving: {label: "KPE.Manager.Filter.Moving", icon: "fa-solid fa-route"},
  spawned: {label: "KPE.Manager.Filter.Spawned", icon: "fa-solid fa-wand-magic-sparkles"}
});
/** The token dispositions, as the Control tab lists them. */
const DISPOSITIONS = localized([[-1, "KPE.Manager.Disposition.Hostile"], [0, "KPE.Manager.Disposition.Neutral"],
  [1, "KPE.Manager.Disposition.Friendly"], [-2, "KPE.Manager.Disposition.Secret"]]);
const kaa = () => animatorApi();

export class ParticleManager extends WindowView(HandlebarsApplicationMixin(ApplicationV2)) {

  static DEFAULT_OPTIONS = {
    id: "kpe-manager",
    // (Always dark: the family's colours are made for it, whatever the interface theme)
    classes: ["themed", "theme-dark", "kfp-app", "kpe-studio", "kpe-manager"],
    window: {title: "KPE.Manager.Title", icon: "fa-solid fa-list-check", resizable: true},
    position: {width: 960, height: 700},
    actions: {
      ...VIEW_ACTIONS,
      switchTab: ParticleManager.#onTab,
      pickFilter: ParticleManager.#onFilter,
      pickRow: ParticleManager.#onRow,
      toggleRow: ParticleManager.#onToggleRow,
      selectAll: ParticleManager.#onSelectAll,
      selectNone: ParticleManager.#onSelectNone,
      placeNew: ParticleManager.#onPlaceNew,
      clearScene: ParticleManager.#onClearScene,
      usePalette: ParticleManager.#onPalette,
      randomSeed: ParticleManager.#onSeed,
      loadPreset: ParticleManager.#onLoadPreset,
      applyLook: ParticleManager.#onApplyLook,
      revertLook: ParticleManager.#onRevertLook,
      saveLook: ParticleManager.#onSaveLook,
      addAura: ParticleManager.#onAddAura,
      removeAura: ParticleManager.#onRemoveAura,
      addEmitter: ParticleManager.#onAddEmitter,
      removeEmitter: ParticleManager.#onRemoveEmitter,
      motionPause: ParticleManager.#onMotionPause,
      motionStop: ParticleManager.#onMotionStop,
      motionReturn: ParticleManager.#onMotionReturn,
      applyTemplate: ParticleManager.#onApplyTemplate,
      playAnimation: ParticleManager.#onPlayAnimation,
      openAnimator: ParticleManager.#onOpenAnimator,
      setLifetime: ParticleManager.#onSetLifetime,
      controlSelected: ParticleManager.#onControl,
      panTo: ParticleManager.#onPan,
      duplicate: ParticleManager.#onDuplicate,
      toggleHidden: ParticleManager.#onToggleHidden,
      deleteSelected: ParticleManager.#onDelete,
      moldToggle: ParticleManager.#onMold,
      moldDraw: ParticleManager.#onMold,
      moldSharp: ParticleManager.#onMold,
      moldRound: ParticleManager.#onMold,
      moldMirror: ParticleManager.#onMold,
      moldCentre: ParticleManager.#onCentre,
      moldReset: ParticleManager.#onMold,
      colDraw: ParticleManager.#onCollision,
      colFinish: ParticleManager.#onCollision,
      colEdge: ParticleManager.#onCollision,
      colOutline: ParticleManager.#onCollision,
      colClear: ParticleManager.#onCollision,
      colClose: ParticleManager.#onCollision,
      colRemove: ParticleManager.#onCollision,
      makeSeal: ParticleManager.#onMakeSeal,
      moldOnMap: ParticleManager.#onMoldOnMap,
      collisionOnMap: ParticleManager.#onCollisionOnMap
    }
  };

  static PARTS = {
    main: {template: `modules/${MODULE_ID}/templates/manager.hbs`, scrollable: [".kpm-list", ".kpe-editor-scroll"]}
  };

  /**
   * Open the manager (optionally focused on some tokens).
   * @param {object} [options]
   * @param {string[]} [options.tokens]
   * @param {string} [options.tab]
   */
  static open({tokens, tab, position}={}) {
    return this.show(position, app => {
      if ( tokens?.length ) app.select(tokens);
      if ( tab ) app.#tab = tab;
    });
  }

  #tab = "look";

  #filter = "all";

  #search = "";

  /** Selected token ids (in the order they were picked). */
  #selected = [];

  /** Unsaved look for the selected particles, and the selection it belongs to. */
  #draft = null;

  #draftFor = "";

  /** Show the unsaved look on the map while editing. */
  #livePreview = true;

  /** Keep the canvas selection in step with the list. */
  #syncCanvas = true;

  /** "These players" picked but nobody ticked yet (nothing changes until someone is). */
  #controlPending = false;

  #preview = new Preview();

  /** Molding the selected particles' outline by hand, over the preview (shown live on the map). */
  #mold = new MoldControls({
    get: () => this.#lookDraft()?.outline ?? null,
    set: (outline, final) => this.#setOutline(outline, final)
  });

  /**
   * The selected particles' collision lines, drawn over the preview in the Collision tab. Changes apply at once (while
   * a point is dragged, they show on the map for you only).
   */
  #collision = Object.assign(new CollisionControls({
    get: () => this.#liveCollision ?? normalizePreset(this.#particles()[0]?.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset ?? {}).collision,
    set: (collision, final) => this.#setCollision(collision, final),
    preset: () => this.#lookDraft(),
    refresh: () => this.render()
  }), {active: true});

  /** Collision lines being dragged (not saved yet). */
  #liveCollision = null;

  /** Ignore our own canvas selection changes. */
  #controlling = false;

  /** Template / animation choices in the Motion tab. */
  #motion = {template: "", animation: ""};

  /* -------------------------------------------- */
  /*  Selection                                   */
  /* -------------------------------------------- */

  get scene() {
    return canvas.scene;
  }

  /** Tokens this manager lists. */
  #listed() {
    const scene = this.scene;
    if ( !scene ) return [];
    // Players see what they control
    return scene.tokens.filter(t => (t.getFlag(MODULE_ID, FLAG_PARTICLE) || !foundry.utils.isEmpty(t.getFlag(MODULE_ID, FLAG_AURAS) ?? {})
      || !foundry.utils.isEmpty(t.getFlag(MODULE_ID, FLAG_EMITTERS) ?? {})) && (game.user.isGM || t.isOwner));
  }

  #docs() {
    return this.#selected.map(id => this.scene?.tokens.get(id)).filter(Boolean);
  }

  #particles() {
    return this.#docs().filter(d => d.getFlag(MODULE_ID, FLAG_PARTICLE));
  }

  /** Select tokens in the list (and on the canvas). */
  select(ids) {
    const before = this.#selected.join(",");
    this.#selected = [...new Set(ids)];
    if ( this.#selected.join(",") !== before ) this.#dropDraft();
    if ( this.#syncCanvas && canvas.ready ) this.#controlOnCanvas();
  }

  /**
   * Select the chosen tokens on the map. Foundry only lets tokens be selected while the token layer is active, so this
   * switches to it when asked to (the "Select on the map" button), and otherwise only follows along when it is.
   */
  #controlOnCanvas({activate=false}={}) {
    if ( !canvas.tokens?.active ) {
      if ( !activate ) return;
      canvas.tokens.activate();
    }
    this.#controlling = true;
    try {
      canvas.tokens.releaseAll?.();
      for ( const d of this.#docs() ) d.object?.control({releaseOthers: false});
    } finally {
      this.#controlling = false;
      this.#echoUntil = Date.now() + 400;
    }
  }

  /** The map's answer to a selection this window just made (it comes back a moment later): not a change to follow. */
  #echoUntil = 0;

  /** The canvas selection changed (outside this window). */
  onCanvasControl() {
    if ( this.#controlling || !this.#syncCanvas ) return;
    if ( Date.now() < this.#echoUntil ) return;
    const listed = new Set(this.#listed().map(d => d.id));
    const picked = selectedTokens().map(t => t.id).filter(id => listed.has(id));
    if ( picked.length ) {
      const before = this.#selected.join(",");
      this.#selected = picked;
      if ( picked.join(",") !== before ) this.#dropDraft();
    }
    this.render();
  }

  /** Forget the unsaved look (and stop showing it on the map). */
  #dropDraft() {
    // (Only this window's own unsaved look leaves the map: another tool's preview, e.g. the Mold tool's, stays)
    if ( this.#draft?._dirty && this.#draftFor ) {
      const mine = new Set(this.#draftFor.split(","));
      const shown = ParticleTokens.previewing.filter(id => mine.has(id));
      if ( shown.length ) ParticleTokens.previewLook(shown, null);
    }
    this.#draft = null;
    this.#draftFor = "";
  }

  #lookDraft() {
    const parts = this.#particles();
    if ( !parts.length ) return null;
    const key = parts.map(d => d.id).join(",");
    if ( !this.#draft || (this.#draftFor !== key) ) {
      this.#draft = normalizePreset(parts[0].getFlag(MODULE_ID, FLAG_PARTICLE).preset);
      this.#draftFor = key;
      this.#draft._dirty = false;
    }
    return this.#draft;
  }

  #setDraft(preset) {
    const dirty = true;
    this.#draft = Object.assign(normalizePreset(preset), {_dirty: dirty});
    this.#draftFor = this.#particles().map(d => d.id).join(",");
    if ( this.#livePreview ) ParticleTokens.previewLook(this.#particles().map(d => d.id), this.#draft);
  }

  /* -------------------------------------------- */
  /*  Context                                     */
  /* -------------------------------------------- */

  /** @override */
  async _prepareContext(_options) {
    const scene = this.scene;
    const ctx = {view: "scene", views: viewsContext("scene"), helpOpen: help.open, helpGuide: hasGuide(),
      scene: !!scene, filters: [], rows: [], isGM: game.user.isGM, animator: !!kaa(),
      undo: game.modules.get(HUB_ID)?.api?.history?.peek()?.label ?? null};
    if ( !scene ) return ctx;
    if ( !this.#preview.app ) this.#preview.mount(document.createElement("div"));
    const grid = scene.dimensions.size;
    const now = game.time.serverTime;
    const api = kaa();
    const listed = this.#listed();
    // Keep the selection to tokens that still exist
    this.#selected = this.#selected.filter(id => listed.some(d => d.id === id));

    const describe = d => {
      const p = d.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset;
      const preset = p ? normalizePreset(p) : null;
      const spawn = d.getFlag(MODULE_ID, FLAG_SPAWN);
      const status = api?.status(d) ?? {playing: false};
      const auras = Object.keys(d.getFlag(MODULE_ID, FLAG_AURAS) ?? {}).length;
      const emitters = Object.keys(d.getFlag(MODULE_ID, FLAG_EMITTERS) ?? {}).length;
      let life = null;
      if ( spawn?.lifetime === "timed" && spawn.until ) life = loc("KPE.Manager.Life.Seconds", {seconds: Math.max(0, Math.ceil((spawn.until - now) / 1000))});
      else if ( spawn?.lifetime === "animation" ) life = loc("KPE.Manager.Life.UntilLands");
      return {
        id: d.id, name: d.name, particle: !!preset, kind: preset ? KINDS[preset.kind]?.label : loc("KPE.Manager.KindToken"),
        thumb: preset ? this.#thumb(preset) : (d.texture?.src ?? ""),
        size: d.width, auras, emitters, hidden: d.hidden, spawned: !!spawn, life,
        moving: status.playing, paused: status.paused, anim: status.anim?.name ?? null,
        selected: this.#selected.includes(d.id),
        search: `${d.name} ${preset?.name ?? ""} ${preset ? KINDS[preset.kind]?.label : ""}`.toLowerCase()
      };
    };
    const all = listed.map(describe);
    const pass = r => {
      if ( this.#filter === "particles" ) return r.particle;
      if ( this.#filter === "decorated" ) return r.auras || r.emitters;
      if ( this.#filter === "moving" ) return r.moving;
      if ( this.#filter === "spawned" ) return r.spawned;
      return true;
    };
    const q = this.#search.trim().toLowerCase();
    ctx.rows = all.filter(pass).map(r => ({...r, hidden2: !!q && !r.search.includes(q)}));
    ctx.filters = Object.entries(FILTERS).map(([key, f]) => ({key, ...f, active: key === this.#filter, count: all.filter(r => {
      if ( key === "particles" ) return r.particle;
      if ( key === "decorated" ) return r.auras || r.emitters;
      if ( key === "moving" ) return r.moving;
      if ( key === "spawned" ) return r.spawned;
      return true;
    }).length}));
    ctx.search = this.#search;
    ctx.total = all.length;
    ctx.sceneEmitters = Object.keys(scene.getFlag(MODULE_ID, FLAG_EMITTERS) ?? {}).length;

    // Editor for the selection
    const docs = this.#docs();
    ctx.count = docs.length;
    ctx.many = docs.length > 1;
    ctx.liveDot = this.#livePreview;
    ctx.syncCanvas = this.#syncCanvas;
    if ( !docs.length ) return ctx;
    const d0 = docs[0];
    const parts = this.#particles();
    ctx.primary = {id: d0.id, name: d0.name};
    ctx.tabs = [
      {key: "look", label: loc("KPE.Manager.Tab.Look"), icon: "fa-solid fa-palette", hint: loc("KPE.Manager.Tab.LookHint"), disabled: !parts.length},
      {key: "shape", label: loc("KPE.Manager.Tab.Shape"), icon: "fa-solid fa-draw-polygon", hint: loc("KPE.Manager.Tab.ShapeHint"), disabled: !parts.length},
      {key: "collision", label: loc("KPE.Manager.Tab.Collision"), icon: "fa-solid fa-road-barrier", hint: loc("KPE.Manager.Tab.CollisionHint"), disabled: !parts.length},
      {key: "seen", label: loc("KPE.Manager.Tab.Seen"), icon: "fa-solid fa-eye", hint: loc("KPE.Manager.Tab.SeenHint")},
      {key: "control", label: loc("KPE.Manager.Tab.Control"), icon: "fa-solid fa-users", hint: loc("KPE.Manager.Tab.ControlHint")},
      {key: "token", label: loc("KPE.Manager.Tab.Token"), icon: "fa-solid fa-user", hint: loc("KPE.Manager.Tab.TokenHint")},
      {key: "attach", label: loc("KPE.Manager.Tab.Attach"), icon: "fa-solid fa-sun", hint: loc("KPE.Manager.Tab.AttachHint")},
      {key: "motion", label: loc("KPE.Manager.Tab.Motion"), icon: "fa-solid fa-route", hint: loc("KPE.Manager.Tab.MotionHint")},
      {key: "life", label: loc("KPE.Manager.Tab.Life"), icon: "fa-solid fa-hourglass-half", hint: loc("KPE.Manager.Tab.LifeHint"), disabled: !parts.length}
    ];
    // Looks, shapes, collision and lifetimes are for particles only (a hero wearing an aura must never get a despawn timer)
    if ( ["look", "shape", "collision", "life"].includes(this.#tab) && !parts.length ) this.#tab = "token";
    for ( const t of ctx.tabs ) t.active = t.key === this.#tab;
    ctx.tab = this.#tab;
    // Drawing tabs get a big preview to draw on
    ctx.bigStage = ["shape", "collision"].includes(this.#tab) && parts.length > 0;
    if ( this.#tab === "collision" ) {
      ctx.collision = this.#collision.context();
      // (Players control it: its walls keep to players' limits)
      const parts = this.#particles();
      ctx.collision.playerLimit = parts.some(d => isPlayerOwned(d) && overPlayerLimits(normalizePreset(d.getFlag(MODULE_ID, FLAG_PARTICLE).preset).collision))
        ? game.i18n.format("KPE.Warn.PlayerCollision", {lines: PLAYER_COLLISION.lines, points: PLAYER_COLLISION.points}) : null;
    }

    // Look
    const draft = this.#lookDraft();
    if ( draft ) {
      ctx.look = {
        draft, dirty: !!draft._dirty, particles: parts.length,
        kinds: Object.entries(KINDS).map(([k, v]) => ({value: k, label: v.label, selected: k === draft.kind})),
        palette: draft.palette.map((c, i) => ({i, value: c})),
        palettes: Object.entries(PALETTE_PRESETS).map(([key, colors]) => ({key, label: PALETTE_LABELS[key] ?? key, gradient: `linear-gradient(90deg, ${colors.join(", ")})`})),
        outline: {...outlineToolsContext(draft.outline, this.#mold.molding),
          centreTip: loc("KPE.Manager.Shape.CentreEachTip")},
        // A rune circle can become a seal: an effect wall in its look, stretched over a room (walls are the GM's)
        canSeal: game.user.isGM && (parts.length === 1) && (draft.kind === "rune"),
        groups: LOOK_GROUPS.map(g => ({label: g.label, fields: g.keys.map(k => {
          const f = LOOK_FIELDS[k];
          return {key: `look.${k}`, label: f.label, min: f.min, max: f.max, step: f.step, value: draft.look[k], text: fmt(draft.look[k], f.step)};
        })})),
        presets: Library.all("particles").map(p => ({value: p.id, label: `${p.name}${p.builtin ? "" : " ★"}`}))
      };
    }

    // Token
    const light = d0.light ?? {};
    const distance = scene.dimensions.distance || 1;
    ctx.token = {
      name: d0.name, size: d0.width, alpha: d0.alpha ?? 1, elevation: d0.elevation ?? 0, rotation: Math.round(d0.rotation ?? 0),
      lockRotation: !!d0.lockRotation, hidden: !!d0.hidden,
      dispositions: DISPOSITIONS.map(([v, label]) => ({value: v, label, selected: v === d0.disposition})),
      lightRadius: Math.round(((light.dim ?? 0) / distance) * 100) / 100,
      lightAlpha: Math.round((light.alpha ?? 0.5) * 100) / 100,
      lightColor: light.color ? String(light.color) : (parts[0] ? normalizePreset(parts[0].getFlag(MODULE_ID, FLAG_PARTICLE).preset).palette[2] : "#ffffff"),
      lightAnimations: LIGHT_ANIMATIONS.map(v => ({value: v, label: LIGHT_ANIMATION_LABELS[v] ?? v, selected: (light.animation?.type ?? "none") === v || (!light.animation?.type && v === "none")}))
    };
    if ( parts.length ) {
      const t = normalizePreset(parts[0].getFlag(MODULE_ID, FLAG_PARTICLE).preset).token;
      Object.assign(ctx.token, {particle: true, layers: selectOptions(TOKEN_LAYERS, t.layer), seen: selectOptions(TOKEN_SEEN, t.seen)});
    }

    // Who controls them (GM, particles only)
    if ( game.user.isGM && parts.length ) {
      const control = controlOf(parts[0]);
      const mode = this.#controlPending ? "players" : control.mode;
      ctx.control = {
        modes: Object.entries(CONTROL_MODES).map(([value, label]) => ({value, label, selected: value === mode})),
        chosen: mode === "players",
        players: game.users.filter(u => !u.isGM).map(u => ({id: u.id, name: u.name, checked: control.users.includes(u.id)})),
        mixed: parts.some(d => JSON.stringify(controlOf(d)) !== JSON.stringify(control))
      };
    }

    // Attachments (of the first selected token)
    const aurasF = d0.getFlag(MODULE_ID, FLAG_AURAS) ?? {};
    const emittersF = d0.getFlag(MODULE_ID, FLAG_EMITTERS) ?? {};
    ctx.attach = {
      auras: Object.entries(aurasF).filter(([, a]) => a).map(([id, a]) => {
        const n = normalizeAura(a);
        return {id, name: n.preset?.name ?? "?", scale: n.scale, below: n.below, alpha: n.alpha, spin: n.spin, thumb: n.preset ? this.#thumb(n.preset) : ""};
      }),
      emitters: Object.entries(emittersF).filter(([, e]) => e).map(([id, e]) => ({id, name: Library.get("emitters", e.emitter)?.name ?? "?"})),
      auraOptions: Library.all("particles").filter(p => ["aura", "rune", "bubble", "vortex", "orb", "mote"].includes(p.kind))
        .map(p => ({value: p.id, label: `${p.name}${p.builtin ? "" : " ★"}`})),
      emitterOptions: Library.all("emitters").filter(e => !e.oneShot).map(e => ({value: e.id, label: `${e.name}${e.builtin ? "" : " ★"}`}))
    };

    // Motion
    const st = api?.status(d0) ?? {playing: false};
    ctx.motion = {
      playing: st.playing, paused: st.paused, anim: st.anim?.name ?? null, animId: st.anim?.id ?? null,
      progress: st.progress != null ? Math.round(st.progress * 100) : null, rate: st.rate ?? 1, copies: st.copies ?? 0,
      templates: (api?.templates() ?? []).map(t => ({value: t.id, label: `${t.category === "attacks" ? "⚔ " : ""}${t.name}`, selected: t.id === this.#motion.template})),
      animations: (api?.animations(scene) ?? []).map(a => ({value: a.id, label: a.name, selected: a.id === this.#motion.animation})),
      targets: game.user.targets.size
    };

    // Lifetime
    const spawn = parts[0]?.getFlag(MODULE_ID, FLAG_SPAWN);
    ctx.life = {
      mode: spawn?.lifetime ?? "forever",
      remaining: spawn?.lifetime === "timed" && spawn.until ? Math.max(0, Math.ceil((spawn.until - now) / 1000)) : null,
      seconds: spawn?.lifetime === "timed" && spawn.until ? Math.max(1, Math.ceil((spawn.until - now) / 1000)) : 60
    };
    ctx.grid = grid;
    return ctx;
  }

  #thumb(preset) {
    try {
      return thumbnail(preset, 64, this.#preview.renderer ?? undefined);
    } catch(err) {
      return "";
    }
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const el = this.element.querySelector("[data-preview]");
    if ( el ) {
      this.#preview.mount(el);
      if ( this.#draft ) this.#preview.showParticle(this.#draft);
    }
    this.#mold.attach((this.#tab === "shape") && context.look ? el : null);
    this.#collision.attach((this.#tab === "collision") && context.bigStage ? el : null);
    this.#drawCollision();
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", event => this.#onInput(event));
    this.element.addEventListener("change", event => this.#onChange(event));
  }

  /** @override (closed for map work, the same manager, its unsaved look still shown on the map, opens again) */
  _onViewClose() {
    this.#mold.destroy();
    this.#collision.destroy();
    this.#clearCollisionLines();
    this.#preview.destroy();
  }

  /** @override (its unsaved look leaves the map) */
  discard() {
    this.#dropDraft();
    super.discard();
  }

  /* -------------------------------------------- */
  /*  Form input                                  */
  /* -------------------------------------------- */

  #onInput(event) {
    const el = event.target;
    if ( el.name === "search" ) {
      this.#search = el.value;
      const q = el.value.trim().toLowerCase();
      for ( const row of this.element.querySelectorAll(".kpm-row") ) row.hidden = !!q && !row.dataset.search.includes(q);
      return;
    }
    if ( el.name?.startsWith("look.") || el.name?.startsWith("palette.") ) {
      this.#editLook(el);
      const out = el.closest(".kfp-range")?.querySelector("output");
      if ( out ) out.textContent = fmt(Number(el.value), Number(el.step) || 1);
      const bar = this.element.querySelector(".kpm-apply");
      bar?.classList.add("kpm-dirty");
      for ( const btn of bar?.querySelectorAll("button[disabled]") ?? [] ) btn.disabled = false;
    }
  }

  #editLook(el) {
    const draft = this.#lookDraft();
    if ( !draft ) return;
    const next = foundry.utils.deepClone(draft);
    if ( el.name.startsWith("palette.") ) next.palette[Number(el.name.slice(8))] = el.value;
    else next.look[el.name.slice(5)] = Number(el.value);
    this.#setDraft(next);
    this.#preview.showParticle(this.#draft);
  }

  async #onChange(event) {
    const el = event.target;
    const name = el.name;
    if ( !name || (name === "search") ) return;
    if ( (el.type === "range") && (name.startsWith("look.") || name.startsWith("palette.")) ) return;
    const value = el.type === "checkbox" ? el.checked : ((el.type === "number") || (el.type === "range") ? Number(el.value) : el.value);
    if ( name === "moldShape" ) {
      if ( value ) this.#mold.shape(value);
      return;
    }
    if ( name.startsWith("col.stops.") ) return this.#collision.stops(Number(name.slice(10)), value);
    if ( name === "kind" ) {
      const draft = this.#lookDraft();
      this.#setDraft({...draft, kind: value, look: undefined});
      return this.render();
    }
    if ( name.startsWith("palette.") ) return;
    if ( name === "livePreview" ) {
      this.#livePreview = value;
      ParticleTokens.previewLook(this.#particles().map(d => d.id), value && this.#draft?._dirty ? this.#draft : null);
      return;
    }
    if ( name === "syncCanvas" ) {
      this.#syncCanvas = value;
      return;
    }
    if ( name.startsWith("motion.") ) {
      this.#motion[name.slice(7)] = value;
      return;
    }
    if ( name === "motionRate" ) {
      await kaa()?.setRate(this.#selected, value);
      return this.render();
    }
    if ( name.startsWith("token.") ) return this.#editToken(name.slice(6), value);
    if ( name.startsWith("control.") ) return this.#editControl(name.slice(8), value);
    if ( name.startsWith("aura.") ) {
      const [, id, key] = name.split(".");
      const d0 = this.#docs()[0];
      const cur = d0?.getFlag(MODULE_ID, FLAG_AURAS)?.[id];
      if ( cur ) {
        const before = snapshot([d0]);
        await d0.update({flags: {[MODULE_ID]: {[FLAG_AURAS]: {[id]: {...cur, [key]: value}}}}}, {[NO_HISTORY]: true});
        remember(loc("KPE.Undo.EditAura"), () => restore(this.scene, before), this.scene);
      }
      return this.render();
    }
  }

  /** A new outline for the selected particles (shown live; Apply makes it permanent). */
  #setOutline(outline, final) {
    const draft = this.#lookDraft();
    if ( !draft ) return;
    this.#setDraft({...foundry.utils.deepClone(draft), outline});
    this.#preview.showParticle(this.#draft);
    const bar = this.element?.querySelector(".kpm-apply");
    bar?.classList.add("kpm-dirty");
    for ( const btn of bar?.querySelectorAll("button[disabled]") ?? [] ) btn.disabled = false;
    if ( final ) this.render();
  }

  /**
   * New collision lines for the selected particles: shown on the map while they are dragged, saved (for everyone, one
   * undo step) when the gesture ends. Their walls follow (the active GM makes them).
   */
  async #setCollision(collision, final) {
    collision = normalizeCollision(collision);
    this.#liveCollision = collision;
    this.#drawCollision();
    if ( !final ) return;
    try {
      await saveCollision(this.#particles(), collision);
    } finally {
      this.#liveCollision = null;
      this.render();
    }
  }

  /** Where the lines are on the map (the Collision tab draws them there for you, on every selected particle). */
  #collisionGraphics() {
    const overlay = game.modules.get(HUB_ID)?.api?.layer?.overlay(`${MODULE_ID}.collision`);
    if ( !overlay ) return null;
    if ( !this.#lines || this.#lines.destroyed || (this.#lines.parent !== overlay) ) this.#lines = overlay.addChild(new PIXI.Graphics());
    return this.#lines;
  }

  /** @type {PIXI.Graphics|null} */
  #lines = null;

  #clearCollisionLines() {
    if ( this.#lines && !this.#lines.destroyed ) this.#lines.clear();
  }

  #drawCollision() {
    if ( (this.#tab !== "collision") || !this.rendered ) return this.#clearCollisionLines();
    const g = this.#collisionGraphics();
    if ( !g ) return;
    g.clear();
    const s = 1 / (canvas.stage?.scale?.x || 1);
    const colours = {move: 0xffb347, sight: 0x4dd2ff, all: 0xff4d6d};
    for ( const d of this.#particles() ) {
      const collision = this.#liveCollision ?? normalizePreset(d.getFlag(MODULE_ID, FLAG_PARTICLE).preset).collision;
      const f = frameOf(d);
      for ( const line of collision?.lines ?? [] ) {
        for ( const [width, colour, alpha] of [[6, 0x000000, 0.4], [3, colours[line.stops], 1]] ) {
          g.lineStyle(width * s, colour, alpha);
          for ( const [a, b] of lineSegments(line) ) {
            const p = toWorld(f, a);
            const q = toWorld(f, b);
            g.moveTo(p.x, p.y);
            g.lineTo(q.x, q.y);
          }
        }
      }
    }
  }

  /** Who controls the selected particles (GM). */
  async #editControl(key, value) {
    const parts = this.#particles();
    if ( !game.user.isGM || !parts.length ) return;
    let spec;
    if ( key === "mode" ) {
      // "These players": wait until someone is ticked
      this.#controlPending = value === "players";
      if ( value === "players" ) return this.render();
      spec = value;
    } else if ( key.startsWith("user.") ) {
      const current = controlOf(parts[0]);
      const users = new Set(this.#controlPending || (current.mode === "players") ? current.users : []);
      if ( value ) users.add(key.slice(5));
      else users.delete(key.slice(5));
      spec = [...users];
    } else return;
    this.#controlPending = false;
    const scene = this.scene;
    const undo = await setControl(scene, parts, spec);
    if ( undo ) remember(loc("KPE.Undo.Control", {count: parts.length}), undo, scene);
    else ui.notifications.warn("KPE.Warn.NoParticleActor", {localize: true});
    this.render();
  }

  /** Token settings apply to every selected token. */
  async #editToken(key, value) {
    const scene = this.scene;
    // Settings kept in the particle's preset only go to particles
    const docs = PRESET_TOKEN_KEYS.includes(key) ? this.#particles() : this.#docs();
    if ( !docs.length ) return;
    const grid = scene.dimensions.size;
    const distance = scene.dimensions.distance || 1;
    const updates = docs.map(d => {
      const u = {_id: d.id};
      switch ( key ) {
        case "size": {
          // (About its centre, as Foundry has it: on hex grids not simply half its size in)
          const s = Math.max(0.1, Math.min(100, value));
          const c = d.getCenterPoint?.() ?? {x: d.x + ((d.width * grid) / 2), y: d.y + ((d.height * grid) / 2)};
          const box = d.getSize?.({width: s, height: s}) ?? {width: s * grid, height: s * grid};
          Object.assign(u, {width: s, height: s, x: c.x - (box.width / 2), y: c.y - (box.height / 2)});
          break;
        }
        case "lightRadius":
          Object.assign(u, {"light.dim": Math.max(0, value) * distance, "light.bright": Math.max(0, value) * distance * 0.35});
          break;
        case "lightAlpha": u["light.alpha"] = Math.max(0, Math.min(1, value)); break;
        case "lightColor": u["light.color"] = value; break;
        case "lightAnimation": u["light.animation.type"] = value === "none" ? null : value; break;
        case "disposition": u.disposition = Number(value); break;
        case "name": if ( docs.length === 1 ) u.name = value; break;
        case "layer":
        case "seen": u[`flags.${MODULE_ID}.${FLAG_PARTICLE}.preset.token.${key}`] = value; break;
        default: u[key] = value;
      }
      return u;
    });
    const before = snapshot(docs, TOKEN_FIELDS[key] ?? [key === "lightRadius" ? "light" : key]);
    await scene.updateEmbeddedDocuments("Token", updates, {[NO_HISTORY]: true, ...PLACE});
    remember(loc("KPE.Undo.EditToken", {field: FIELD_NAMES[key] ?? key}), () => restore(scene, before), scene);
    this.render();
  }

  /* -------------------------------------------- */
  /*  Actions: list                               */
  /* -------------------------------------------- */

  static #onMold(_event, target) {
    if ( this.#mold.action(target.dataset.action) ) this.render();
  }

  static #onCollision(_event, target) {
    if ( this.#collision.action(target.dataset.action, target) ) this.render();
  }

  /**
   * Centre the selected particles on their shapes: each token moves to its shape's middle and fits round it, the
   * shapes staying where they are (unsaved look edits are applied with it).
   */
  static async #onCentre() {
    const parts = this.#particles();
    if ( !parts.length ) return;
    const draft = this.#draft?._dirty ? normalizePreset(this.#draft) : null;
    const scene = this.scene;
    const updates = [];
    for ( const d of parts ) {
      const data = d.getFlag(MODULE_ID, FLAG_PARTICLE);
      const preset = draft ? lookFor(draft, d) : normalizePreset(data.preset);
      const u = centreUpdate(d, {preset});
      if ( !u && !draft ) continue;
      const next = normalizePreset({...preset, outline: u ? u.outline : preset.outline});
      const src = await bake(next);
      updates.push({_id: d.id, ...(u ? {x: u.x, y: u.y, width: u.width, height: u.height} : {}), "texture.src": src,
        flags: {[MODULE_ID]: {[FLAG_PARTICLE]: {preset: next, variant: data.variant ?? 0}}}});
    }
    if ( !updates.length ) return ui.notifications.info("KPE.Info.Centred", {localize: true});
    ParticleTokens.previewLook(parts.map(d => d.id), null);
    const before = snapshot(parts, ["x", "y", "width", "height", "texture.src"]);
    await scene.updateEmbeddedDocuments("Token", updates, {[NO_HISTORY]: true, ...PLACE});
    remember(loc("KPE.Undo.Centre", {count: updates.length}), () => restore(scene, before), scene);
    this.#draft = null;
    this.#draftFor = "";
    this.render();
  }

  /** Turn the selected rune circle into a seal you can stretch over a room (with what you see, unsaved edits included). */
  static async #onMakeSeal() {
    const parts = this.#particles();
    if ( parts.length !== 1 ) return;
    const preset = this.#draft?._dirty ? normalizePreset(this.#draft) : null;
    this.#dropDraft();
    const wall = await particleToSeal(parts[0], {preset});
    // (Then its walls are dragged over the room on the map: the window gets out of the way)
    if ( wall ) closeForMapWork(this);
  }

  /** Shape the selected particle right where it stands: the Mold tool, with it picked. */
  static #onMoldOnMap() {
    this.#toolOnMap("kpeMold");
  }

  /** Draw the selected particle's collision lines on the map: the Collision tool, with it picked. */
  static #onCollisionOnMap() {
    this.#toolOnMap("kpeCollision");
  }

  #toolOnMap(tool) {
    const doc = this.#particles()[0];
    if ( !doc?.object || !doc.isOwner ) return;
    // (The tool starts on the selected particle)
    selectTokens([doc.object]);
    closeForMapWork(this);
    game.modules.get(HUB_ID)?.api?.activateTool(tool);
  }

  static #onTab(_event, target) {
    if ( target.disabled ) return;
    this.#tab = target.dataset.tab;
    this.#collision.selected = -1;
    this.render();
  }

  static #onFilter(_event, target) {
    this.#filter = target.dataset.filter;
    this.render();
  }

  static #onRow(event, target) {
    const id = target.closest("[data-token]").dataset.token;
    if ( event.shiftKey || event.ctrlKey || event.metaKey ) {
      const has = this.#selected.includes(id);
      this.select(has ? this.#selected.filter(x => x !== id) : [...this.#selected, id]);
    } else this.select([id]);
    this.render();
  }

  /** A row's box: add it to the selection, or take it out (the mouse-only Ctrl-click). */
  static #onToggleRow(event, target) {
    event.stopPropagation();
    const id = target.closest("[data-token]").dataset.token;
    const has = this.#selected.includes(id);
    this.select(has ? this.#selected.filter(x => x !== id) : [...this.#selected, id]);
    this.render();
  }

  static #onSelectAll() {
    const ctx = this.element.querySelectorAll(".kpm-row:not([hidden])");
    this.select([...ctx].map(r => r.dataset.token));
    this.render();
  }

  static #onSelectNone() {
    this.select([]);
    this.render();
  }

  static #onPlaceNew() {
    game.modules.get(HUB_ID)?.api.activateTool("kpePlace");
    closeForMapWork(this);
  }

  static async #onClearScene() {
    await game.modules.get(MODULE_ID).api.clearScene({confirm: true});
    this.select([]);
    this.render();
  }

  /* -------------------------------------------- */
  /*  Actions: look                               */
  /* -------------------------------------------- */

  static #onPalette(_event, target) {
    const draft = this.#lookDraft();
    const colors = PALETTE_PRESETS[target.dataset.palette];
    if ( !draft || !colors ) return;
    this.#setDraft({...draft, palette: [...colors]});
    this.render();
  }

  static #onSeed() {
    const draft = this.#lookDraft();
    if ( !draft ) return;
    this.#setDraft({...draft, seed: Math.floor(Math.random() * 99999)});
    this.render();
  }

  static #onLoadPreset() {
    const id = this.element.querySelector("[name='lookPreset']")?.value;
    const p = Library.get("particles", id);
    if ( !p ) return;
    this.#setDraft({...p});
    this.render();
  }

  /** Make the edited look permanent on every selected particle (for everyone). */
  static async #onApplyLook() {
    const draft = this.#draft;
    const parts = this.#particles();
    if ( !draft || !parts.length ) return;
    const preset = normalizePreset(draft);
    const src = await bake(preset);
    const follow = this.element?.querySelector("[name='lightFollows']")?.checked ?? true;
    const updates = parts.map(d => {
      const u = {_id: d.id, "texture.src": src,
        flags: {[MODULE_ID]: {[FLAG_PARTICLE]: {preset: lookFor(preset, d), variant: d.getFlag(MODULE_ID, FLAG_PARTICLE)?.variant ?? 0}}}};
      if ( follow && d.light?.dim ) u["light.color"] = preset.palette[2];
      return u;
    });
    ParticleTokens.previewLook(parts.map(d => d.id), null);
    const scene = this.scene;
    const before = snapshot(parts, ["texture.src", "light"]);
    await scene.updateEmbeddedDocuments("Token", updates, {[NO_HISTORY]: true});
    remember(loc("KPE.Undo.Look", {count: parts.length}), () => restore(scene, before), scene);
    this.#draft = null;
    this.#draftFor = "";
    ui.notifications.info(game.i18n.format("KPE.Info.LookApplied", {count: parts.length}));
    this.render();
  }

  static #onRevertLook() {
    this.#dropDraft();
    this.render();
  }

  static async #onSaveLook() {
    // The library is a world setting: GMs only
    if ( !game.user.isGM ) return;
    const draft = this.#lookDraft();
    if ( !draft ) return;
    const saved = await Library.save("particles", {...draft, id: null, name: `${draft.name}${draft.builtin ? "" : " (edited)"}`}, {copy: true});
    ui.notifications.info(game.i18n.format("KPE.Info.Saved", {name: saved.name}));
  }

  /* -------------------------------------------- */
  /*  Actions: attachments                        */
  /* -------------------------------------------- */

  static async #onAddAura() {
    const id = this.element.querySelector("[name='newAura']")?.value;
    if ( !id ) return;
    await game.modules.get(MODULE_ID).api.attachAura(this.#docs(), id);
    this.render();
  }

  static async #onRemoveAura(_event, target) {
    const id = target.closest("[data-aura]").dataset.aura;
    await game.modules.get(MODULE_ID).api.removeAuras(this.#docs(), id);
    this.render();
  }

  static async #onAddEmitter() {
    const id = this.element.querySelector("[name='newEmitter']")?.value;
    if ( !id ) return;
    await game.modules.get(MODULE_ID).api.addEmitter(this.#docs(), id);
    this.render();
  }

  static async #onRemoveEmitter(_event, target) {
    const id = target.closest("[data-emitter]").dataset.emitter;
    await game.modules.get(MODULE_ID).api.removeEmitters(this.#docs(), id);
    this.render();
  }

  /* -------------------------------------------- */
  /*  Actions: motion                             */
  /* -------------------------------------------- */

  static async #onMotionPause() {
    await kaa()?.togglePause(this.#selected);
    this.render();
  }

  static async #onMotionStop() {
    await kaa()?.stop(this.#selected, {mode: "here"});
    this.render();
  }

  static async #onMotionReturn() {
    await kaa()?.stop(this.#selected, {mode: "origin"});
    this.render();
  }

  static async #onApplyTemplate() {
    const api = kaa();
    const id = this.#motion.template || this.element.querySelector("[name='motion.template']")?.value;
    if ( !api || !id ) return;
    await api.applyTemplate(id, this.#selected, {scene: this.scene.id});
    this.render();
  }

  static async #onPlayAnimation() {
    const api = kaa();
    const id = this.#motion.animation || this.element.querySelector("[name='motion.animation']")?.value;
    if ( !api || !id ) return;
    await api.play(id, this.#selected);
    this.render();
  }

  static #onOpenAnimator() {
    const api = kaa();
    const animId = api?.status(this.#docs()[0])?.anim?.id;
    api?.openPanel(animId ? {animId} : {});
  }

  /* -------------------------------------------- */
  /*  Actions: lifetime                           */
  /* -------------------------------------------- */

  static async #onSetLifetime(_event, target) {
    const mode = target.dataset.mode;
    const seconds = Number(this.element.querySelector("[name='lifeSeconds']")?.value) || 60;
    const now = game.time.serverTime;
    const parts = this.#particles();
    if ( !parts.length ) return;
    const updates = parts.map(d => {
      const cur = d.getFlag(MODULE_ID, FLAG_SPAWN) ?? {};
      if ( mode === "forever" ) return {_id: d.id, flags: {[MODULE_ID]: {[FLAG_SPAWN]: cur.cast ? {...cur, lifetime: "forever", until: null} : DEL()}}};
      return {_id: d.id, flags: {[MODULE_ID]: {[FLAG_SPAWN]: {...cur, cast: cur.cast ?? foundry.utils.randomID(10), lifetime: "timed", until: now + (seconds * 1000)}}}};
    });
    const scene = this.scene;
    const before = snapshot(parts);
    await scene.updateEmbeddedDocuments("Token", updates, {[NO_HISTORY]: true});
    remember(loc("KPE.Undo.Lifetime"), () => restore(scene, before), scene);
    this.render();
  }

  /* -------------------------------------------- */
  /*  Actions: selection                          */
  /* -------------------------------------------- */

  static #onControl() {
    this.#controlOnCanvas({activate: true});
  }

  static #onPan() {
    const docs = this.#docs();
    if ( !docs.length ) return;
    const g = this.scene.dimensions.size;
    const xs = docs.map(d => d.x + ((d.width * g) / 2));
    const ys = docs.map(d => d.y + ((d.height * g) / 2));
    canvas.animatePan({x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, duration: 300});
  }

  static async #onDuplicate() {
    if ( !game.user.isGM ) return;
    // Only particles are copied (copying a character token is a job for Foundry's own tools)
    const docs = this.#particles();
    if ( !docs.length ) return;
    const g = this.scene.dimensions.size;
    const data = docs.map(d => {
      const o = d.toObject();
      delete o._id;
      o.x += g * 0.5;
      o.y += g * 0.5;
      // A copy starts still and outside any running animation or cast
      if ( o.flags?.[ANIMATOR_ID] ) delete o.flags[ANIMATOR_ID];
      return o;
    });
    const scene = this.scene;
    const made = await scene.createEmbeddedDocuments("Token", data, {[NO_HISTORY]: true});
    const ids = made.map(d => d.id);
    remember(loc("KPE.Undo.Duplicate", {count: ids.length}), () => removeTokens(scene, ids), scene);
    this.select(ids);
    this.render();
  }

  /** The list's Hide button: the same as the Token tab's Hidden box, for the selected tokens. */
  static async #onToggleHidden() {
    const docs = this.#docs();
    if ( docs.length ) await this.#editToken("hidden", !docs.every(d => d.hidden));
  }

  static async #onDelete() {
    const docs = this.#docs();
    if ( !docs.length ) return;
    const ok = await DialogV2.confirm({window: {title: loc("KPE.Manager.DeleteTitle")},
      content: `<p>${docs.length === 1 ? loc("KPE.Manager.DeleteOne", {name: foundry.utils.escapeHTML(docs[0].name)})
        : loc("KPE.Manager.DeleteMany", {count: docs.length})}</p>`});
    if ( !ok ) return;
    // Particles go; other tokens only lose their auras and emitters
    const scene = this.scene;
    const particles = docs.filter(d => d.getFlag(MODULE_ID, FLAG_PARTICLE));
    const others = docs.filter(d => !d.getFlag(MODULE_ID, FLAG_PARTICLE));
    const saved = copies(particles);
    const before = snapshot(others);
    if ( particles.length ) await removeTokens(scene, particles.map(d => d.id));
    if ( others.length ) {
      await scene.updateEmbeddedDocuments("Token", others.map(d => ({_id: d.id, flags: {[MODULE_ID]: {[FLAG_AURAS]: DEL(), [FLAG_EMITTERS]: DEL()}}})),
        {[NO_HISTORY]: true});
    }
    remember(loc("KPE.Undo.Delete", {count: docs.length}), async () => {
      await recreate(scene, saved);
      await restore(scene, before);
    }, scene);
    this.select([]);
    this.render();
  }
}

registerView("scene", ParticleManager);
