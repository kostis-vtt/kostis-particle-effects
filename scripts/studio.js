// The Particle Studio: browse, edit, save and use particles, emitters and effects, with a live preview.

import {ANIMATOR_ID, HUB_ID, MODULE_ID} from "./const.js";
import {loc, localized} from "./i18n.js";
import {KINDS} from "./shader.js";
import {CATEGORIES, LIGHT_ANIMATIONS, LIGHT_ANIMATION_LABELS, LOOK_FIELDS, PALETTE_LABELS, PALETTE_PRESETS, TOKEN_LAYERS,
  TOKEN_SEEN, normalizePreset} from "./presets.js";
import {CollisionControls} from "./collision-editor.js";
import {AREAS, BEHAVIORS, BLENDS, EMITTER_FIELDS, normalizeEmitter} from "./emitter-presets.js";
import {ANCHORS, LIFETIMES, SPAWN_AT, normalizeEffect} from "./effect-presets.js";
import {EFFECT_OWNERS} from "./ownership.js";
import {Library} from "./library.js";
import {Preview} from "./preview.js";
import {Emitters, emitterParticle} from "./emitters.js";
import {effectNeedsTargets} from "./caster.js";
import {bake} from "./textures.js";
import {State} from "./state.js";
import {selectedTokens} from "./selection.js";
import {LINE_STYLES} from "./line-shader.js";
import {MAX_LAYERS, normalizeLayer, normalizeWallPreset} from "./wall-presets.js";
import {wallEditorContext} from "./wall-ui.js";
import {wallThumbnail} from "./wall-render.js";
import {WALL_SHAPES, WallShapeTool} from "./wall-tools.js";
import {dragData} from "./drop.js";
import {Walls} from "./walls-api.js";
import {MoldControls, outlineToolsContext} from "./outline-editor.js";
import {LOOK_GROUPS, VIEW_ACTIONS, WindowView, closeForMapWork, fmt, help, registerView, selectOptions, viewsContext} from "./window-ui.js";
import {hasGuide} from "./manual.js";
import {PERM, can} from "./perms.js";
import {chooseImport, downloadDesigns} from "./share.js";

const {ApplicationV2, HandlebarsApplicationMixin, DialogV2} = foundry.applications.api;

const EMITTER_GROUPS = localized([
  {label: "KPE.Emitter.Group.Flow", keys: ["rate", "count", "burst"]},
  {label: "KPE.Emitter.Group.Life", keys: ["lifeMin", "lifeMax", "fadeIn", "fadeOut"]},
  {label: "KPE.Emitter.Group.Movement", keys: ["speedMin", "speedMax", "angle", "spread", "gravity", "orbitSpeed"]},
  {label: "KPE.Emitter.Group.Look", keys: ["radius", "sizeMin", "sizeMax", "grow", "alphaMin", "alphaMax", "spin"]}
]);
const TAB_CATEGORIES = {
  particles: CATEGORIES,
  ...localized({
    emitters: {emitters: {label: "KPE.Category.Emitters", icon: "fa-solid fa-fire-flame-curved"},
      bursts: {label: "KPE.Category.Bursts", icon: "fa-solid fa-burst"}, mine: {label: "KPE.Category.MyEmitters", icon: "fa-solid fa-bookmark"}},
    effects: {effects: {label: "KPE.Category.Effects", icon: "fa-solid fa-wand-magic-sparkles"},
      mine: {label: "KPE.Category.MyEffects", icon: "fa-solid fa-bookmark"}},
    walls: {walls: {label: "KPE.Category.WallStyles", icon: "fa-solid fa-road-barrier"},
      mine: {label: "KPE.Category.MyWalls", icon: "fa-solid fa-bookmark"}}
  })
};
const NORMALIZE = {particles: normalizePreset, emitters: normalizeEmitter, effects: normalizeEffect, walls: normalizeWallPreset};
/** The particle editor's parts (like the manager's tabs). */
const PARTS = localized({
  look: {label: "KPE.Studio.Part.Look", icon: "fa-solid fa-palette", hint: "KPE.Studio.Part.LookHint"},
  shape: {label: "KPE.Studio.Part.Shape", icon: "fa-solid fa-draw-polygon", hint: "KPE.Studio.Part.ShapeHint"},
  collision: {label: "KPE.Studio.Part.Collision", icon: "fa-solid fa-road-barrier", hint: "KPE.Studio.Part.CollisionHint"},
  seen: {label: "KPE.Studio.Part.Seen", icon: "fa-solid fa-eye", hint: "KPE.Studio.Part.SeenHint"},
  token: {label: "KPE.Studio.Part.Token", icon: "fa-solid fa-user", hint: "KPE.Studio.Part.TokenHint"}
});

export class ParticleStudio extends WindowView(HandlebarsApplicationMixin(ApplicationV2)) {

  static DEFAULT_OPTIONS = {
    id: "kpe-studio",
    // (Always dark: the family's colours are made for it, whatever the interface theme)
    classes: ["themed", "theme-dark", "kfp-app", "kpe-studio"],
    window: {title: "KPE.Studio.Title", icon: "fa-solid fa-wand-sparkles", resizable: true},
    position: {width: 1000, height: 700},
    actions: {
      ...VIEW_ACTIONS,
      switchTab: ParticleStudio.#onTab,
      pickCategory: ParticleStudio.#onCategory,
      selectItem: ParticleStudio.#onSelect,
      newItem: ParticleStudio.#onNew,
      saveItem: ParticleStudio.#onSave,
      saveCopy: ParticleStudio.#onSaveCopy,
      resetItem: ParticleStudio.#onReset,
      deleteItem: ParticleStudio.#onDelete,
      randomSeed: ParticleStudio.#onRandomSeed,
      usePalette: ParticleStudio.#onPalette,
      spawnOnMap: ParticleStudio.#onSpawnTool,
      attachAura: ParticleStudio.#onAttachAura,
      removeAuras: ParticleStudio.#onRemoveAuras,
      bakeImage: ParticleStudio.#onBake,
      attachEmitter: ParticleStudio.#onAttachEmitter,
      removeEmitters: ParticleStudio.#onRemoveEmitters,
      placeEmitter: ParticleStudio.#onPlaceEmitter,
      burstHere: ParticleStudio.#onBurst,
      castEffect: ParticleStudio.#onCast,
      wallPalette: ParticleStudio.#onWallPalette,
      drawWall: ParticleStudio.#onDrawWall,
      applyWall: ParticleStudio.#onApplyWall,
      openWalls: ParticleStudio.#onOpenWalls,
      moldToggle: ParticleStudio.#onMold,
      moldDraw: ParticleStudio.#onMold,
      moldSharp: ParticleStudio.#onMold,
      moldRound: ParticleStudio.#onMold,
      moldMirror: ParticleStudio.#onMold,
      moldCentre: ParticleStudio.#onMold,
      moldReset: ParticleStudio.#onMold,
      partTab: ParticleStudio.#onPart,
      colToggle: ParticleStudio.#onCollision,
      colDraw: ParticleStudio.#onCollision,
      colFinish: ParticleStudio.#onCollision,
      colEdge: ParticleStudio.#onCollision,
      colOutline: ParticleStudio.#onCollision,
      colClear: ParticleStudio.#onCollision,
      colClose: ParticleStudio.#onCollision,
      colRemove: ParticleStudio.#onCollision,
      addLayer: ParticleStudio.#onAddLayer,
      shapeMotion: ParticleStudio.#onShapeMotion,
      exportDesigns: ParticleStudio.#onExport,
      importDesigns: ParticleStudio.#onImport,
      removeLayer: ParticleStudio.#onRemoveLayer
    }
  };

  static PARTS = {
    main: {template: `modules/${MODULE_ID}/templates/studio.hbs`, scrollable: [".kpe-grid", ".kpe-editor-scroll"]}
  };

  static open({tab, position}={}) {
    return this.show(position, app => {
      State.live = app.#live;
      if ( tab ) app.#tab = tab;
    });
  }

  #tab = "particles";

  #category = {particles: "orbs", emitters: "emitters", effects: "effects", walls: "walls"};

  /** How new walls are drawn: Foundry's wall tool, or a shape. */
  #wallTool = "walls";

  #search = "";

  /** Unsaved edits of the selected item, per tab. */
  #draft = {particles: null, emitters: null, effects: null, walls: null};

  #dirty = {particles: false, emitters: false, effects: false, walls: false};

  #preview = new Preview();

  /** Waiting for a template saved from an effect's motion: {id, name, known} (the effect, and the template ids before). */
  #motionWatch = null;

  #settingHooks = [];

  /** The particle editor's part being shown (look, shape, collision, seen, token). */
  #part = "look";

  /** The particle's collision lines, drawn over the preview in its Collision part. */
  #collision = Object.assign(new CollisionControls({
    get: () => this.#current("particles")?.collision ?? null,
    set: (collision, final) => this.#setCollision(collision, final),
    preset: () => this.#current("particles"),
    refresh: () => this.render()
  }), {active: true});

  /** Molding the particle's outline by hand, over the preview. */
  #mold = new MoldControls({
    get: () => this.#current("particles")?.outline ?? null,
    set: (outline, final) => this.#setOutline(outline, final)
  });

  get api() {
    return game.modules.get(MODULE_ID).api;
  }

  /** The item being edited on a tab (a normalized copy). */
  #current(tab=this.#tab) {
    if ( !this.#draft[tab] ) {
      const id = State.selected[tab];
      const item = Library.get(tab, id) ?? Library.all(tab).find(x => this.#inCategory(tab, x)) ?? Library.all(tab)[0];
      this.#draft[tab] = item ? foundry.utils.deepClone(item) : null;
      this.#dirty[tab] = false;
      if ( item ) State.select(tab, item.id);
    }
    return this.#draft[tab];
  }

  #inCategory(tab, item) {
    const cat = this.#category[tab];
    if ( cat === "mine" ) return !item.builtin;
    if ( tab === "emitters" ) return item.builtin && ((cat === "bursts") === !!item.oneShot);
    return item.builtin && (item.category === cat);
  }

  /* -------------------------------------------- */
  /*  Context                                     */
  /* -------------------------------------------- */

  /** @override */
  async _prepareContext(_options) {
    // The preview app must exist before thumbnails are rendered
    if ( !this.#preview.app ) this.#preview.mount(document.createElement("div"));
    if ( (this.#tab === "walls") && !game.user.isGM ) this.#tab = "particles";
    const tab = this.#tab;
    const cats = TAB_CATEGORIES[tab];
    const all = Library.all(tab);
    const q = this.#search.trim().toLowerCase();
    const current = this.#current(tab);
    const thumbOf = item => {
      try {
        if ( tab === "particles" ) return this.#preview.thumb(item);
        if ( tab === "emitters" ) return this.#preview.thumb(emitterParticle(item));
        if ( tab === "walls" ) return this.#preview.renderer ? wallThumbnail(item.look, this.#preview.renderer, 96, 96) : "";
        return this.#preview.thumb(Library.get("particles", item.particle) ?? Library.get("particles", "builtin-spark"));
      } catch(err) {
        console.warn(`${MODULE_ID} | thumbnail`, err);
        return "";
      }
    };
    const cards = all.filter(x => this.#inCategory(tab, x)).map(x => ({
      id: x.id, name: x.name, description: x.description, builtin: x.builtin, thumb: thumbOf(x),
      selected: x.id === current?.id, edited: !!x.edited,
      hidden: !!q && !`${x.name} ${x.description}`.toLowerCase().includes(q),
      badge: tab === "particles" ? KINDS[x.kind]?.label : (tab === "emitters" ? (x.oneShot ? loc("KPE.Studio.BadgeBurst") : loc("KPE.Studio.BadgeRate", {rate: x.rate}))
        : (tab === "walls" ? LINE_STYLES[x.look.style]?.label : null))
    }));
    const categories = Object.entries(cats).map(([key, c]) => ({
      key, ...c, active: key === this.#category[tab],
      count: all.filter(x => (key === "mine" ? !x.builtin : (tab === "emitters" ? (x.builtin && ((key === "bursts") === !!x.oneShot)) : (x.builtin && x.category === key)))).length
    }));
    return {
      view: "library", views: viewsContext("library"), helpOpen: help.open, helpGuide: hasGuide(),
      dragHint: loc({particles: "KPE.Studio.DragHint.Particles", emitters: "KPE.Studio.DragHint.Emitters",
        effects: "KPE.Studio.DragHint.Effects", walls: "KPE.Studio.DragHint.Walls"}[tab]),
      tab, tabs: [
        {key: "particles", label: loc("KPE.Studio.Tab.Particles"), icon: "fa-solid fa-circle-nodes", active: tab === "particles"},
        {key: "emitters", label: loc("KPE.Studio.Tab.Emitters"), icon: "fa-solid fa-fire-flame-curved", active: tab === "emitters"},
        {key: "effects", label: loc("KPE.Studio.Tab.Effects"), icon: "fa-solid fa-wand-magic-sparkles", active: tab === "effects"},
        // (Walls are the GM's: players can't change the scene's walls)
        ...(game.user.isGM ? [{key: "walls", label: loc("KPE.Studio.Tab.Walls"), icon: "fa-solid fa-road-barrier", active: tab === "walls"}] : [])
      ],
      categories, cards, search: this.#search, empty: !cards.length,
      item: current, dirty: this.#dirty[tab], isGM: game.user.isGM,
      edited: !!current?.builtin && Library.edited(tab, current.id),
      // (What this user may do with designs: Permissions)
      canSave: can(game.user, PERM.library) || can(game.user, PERM.libraryAll),
      canChange: Library.canChange(tab, current),
      editor: current ? this.#editorContext(tab, current) : null,
      selected: selectedTokens().length,
      undo: game.modules.get(HUB_ID)?.api?.history?.peek()?.label ?? null,
      targets: game.user.targets.size
    };
  }

  #slider(obj, key, f) {
    return {key, label: f.label, min: f.min, max: f.max, step: f.step, value: obj[key], text: fmt(obj[key], f.step)};
  }

  #editorContext(tab, item) {
    if ( tab === "walls" ) {
      return {
        walls: true,
        w: wallEditorContext(item),
        tools: Object.entries(WALL_SHAPES).map(([k, t]) => ({value: k, label: t.label, selected: k === this.#wallTool}))
      };
    }
    if ( tab === "particles" ) {
      return {
        particles: true,
        kinds: selectOptions(KINDS, item.kind),
        palette: item.palette.map((c, i) => ({i, value: c})),
        palettes: Object.entries(PALETTE_PRESETS).map(([key, colors]) => ({key, label: PALETTE_LABELS[key] ?? key, colors,
          gradient: `linear-gradient(90deg, ${colors.join(", ")})`})),
        part: this.#part,
        parts: Object.entries(PARTS).map(([key, p]) => ({key, ...p, active: key === this.#part})),
        outline: outlineToolsContext(item.outline, this.#mold.molding),
        collision: this.#collision.context(),
        groups: LOOK_GROUPS.map(g => ({label: g.label,
          fields: g.keys.map(k => ({...this.#slider(item.look, k, LOOK_FIELDS[k]), key: `look.${k}`}))})),
        token: item.token,
        layers: selectOptions(TOKEN_LAYERS, item.token.layer),
        seen: selectOptions(TOKEN_SEEN, item.token.seen),
        lightAnimations: LIGHT_ANIMATIONS.map(v => ({value: v, label: LIGHT_ANIMATION_LABELS[v] ?? v, selected: v === item.token.light.animation}))
      };
    }
    if ( tab === "emitters" ) {
      const particles = Library.all("particles");
      const pid = typeof item.particle === "object" ? item.particle.id : item.particle;
      return {
        emitters: true,
        particleOptions: [{value: "inherit", label: loc("KPE.Studio.InheritColours"), selected: pid === "inherit"},
          ...particles.map(p => ({value: p.id, label: `${p.name}${p.builtin ? "" : " ★"}`, selected: p.id === pid}))],
        areas: selectOptions(AREAS, item.area),
        behaviors: selectOptions(BEHAVIORS, item.behavior),
        blends: selectOptions(BLENDS, item.blend),
        groups: EMITTER_GROUPS.map(g => ({label: g.label, fields: g.keys.map(k => this.#slider(item, k, EMITTER_FIELDS[k]))}))
      };
    }
    const particles = Library.all("particles");
    const emitters = Library.all("emitters");
    const kaa = game.modules.get(ANIMATOR_ID);
    const templates = kaa?.active ? kaa.api.templates() : [];
    const opt = (list, value, filter=() => true) => [{value: "", label: loc("KPE.Common.None"), selected: !value},
      ...list.filter(filter).map(x => ({value: x.id, label: `${x.name}${x.builtin === false ? " ★" : ""}`, selected: x.id === value}))];
    return {
      effects: true,
      particleOptions: particles.map(p => ({value: p.id, label: p.name, selected: p.id === item.particle})),
      spawnAt: selectOptions(SPAWN_AT, item.spawnAt),
      anchors: selectOptions(ANCHORS, item.anchor),
      lifetimes: selectOptions(LIFETIMES, item.lifetime),
      owners: selectOptions(EFFECT_OWNERS, item.owners),
      animator: !!kaa?.active,
      // (Animations are the GM's)
      canShapeMotion: game.user.isGM && !!kaa?.active && !!item.animation && (typeof kaa.api?.editTemplate === "function"),
      templateOptions: opt(templates.map(t => ({...t, name: `${t.category === "attacks" ? "⚔ " : ""}${t.name}`})), item.animation),
      trailOptions: opt(emitters, item.trail, e => !e.oneShot),
      impactOptions: opt(emitters, item.impact, e => e.oneShot),
      auraOptions: opt(particles, item.casterAura, p => ["aura", "rune", "bubble", "vortex"].includes(p.kind)),
      timed: item.lifetime === "timed"
    };
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#preview.mount(this.element.querySelector("[data-preview]"));
    this.#showPreview();
    const particles = this.#tab === "particles";
    // One editor over the preview: the outline's points in Shape, the collision lines in Collision
    this.#mold.attach(particles && (this.#part === "shape") ? this.element.querySelector("[data-preview]") : null);
    this.#collision.attach(particles && (this.#part === "collision") ? this.element.querySelector("[data-preview]") : null);
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", event => this.#onInput(event));
    this.element.addEventListener("change", event => this.#onChange(event));
    this.element.addEventListener("dragstart", event => this.#onDragStart(event));
    // A motion shaped by hand and saved as a template becomes the effect's motion (heard while the studio is kept,
    // closed too: it closes while the motion is shaped on the map)
    if ( !this.#settingHooks.length ) {
      const onSetting = setting => {
        if ( setting?.key === `${ANIMATOR_ID}.library` ) this.#onTemplatesChanged();
      };
      this.#settingHooks = [["createSetting", Hooks.on("createSetting", onSetting)], ["updateSetting", Hooks.on("updateSetting", onSetting)]];
    }
  }

  /** @override (closed for map work, the same studio, unsaved edits and all, opens again) */
  _onViewClose() {
    this.#mold.destroy();
    this.#collision.destroy();
    this.#preview.destroy();
  }

  /** @override (its unsaved edits go: the tools use saved items again) */
  discard() {
    super.discard();
    for ( const [name, id] of this.#settingHooks ) Hooks.off(name, id);
    this.#settingHooks = [];
    if ( State.live === this.#live ) State.dropDrafts();
  }

  /** The tools use this studio's unsaved edits of the item they use, as they are now. */
  #live = tab => ((ParticleStudio.instance === this) && this.#dirty[tab] && this.#draft[tab]
    && (this.#draft[tab].id === State.selected[tab]) ? this.#draft[tab] : null);

  #showPreview() {
    const item = this.#current();
    if ( !item || !this.#preview.app ) return;
    if ( this.#tab === "particles" ) this.#preview.showParticle(item);
    else if ( this.#tab === "emitters" ) this.#preview.showEmitter(item, emitterParticle(item));
    else if ( this.#tab === "walls" ) this.#preview.showWall(item);
    else this.#preview.showParticle(Library.get("particles", item.particle) ?? Library.get("particles", "builtin-spark"));
  }

  /** A card is dragged (onto the map: it is used there; the one open goes as it is, unsaved changes included). */
  #onDragStart(event) {
    const card = event.target?.closest?.(".kpe-card[data-id]");
    if ( !card || !event.dataTransfer ) return;
    const tab = this.#tab;
    const id = card.dataset.id;
    const open = this.#draft[tab];
    const draft = open && (open.id === id) && this.#dirty[tab] ? open : null;
    event.dataTransfer.setData("text/plain", JSON.stringify(dragData(tab, id, draft)));
    event.dataTransfer.effectAllowed = "copy";
  }

  /** Read a form control into the draft. */
  #read(el) {
    const item = this.#current();
    if ( !item || !el.name || (el.name === "search") || (el.name === "moldShape") || el.name.startsWith("col.") ) return false;
    if ( el.name === "wallTool" ) {
      this.#wallTool = el.value;
      return false;
    }
    let v = el.type === "checkbox" ? el.checked : el.value;
    // An emptied optional field means "none" (check before turning numbers into numbers: Number("") is 0)
    if ( (v === "") && el.dataset.nullable ) v = null;
    else if ( (el.type === "range") || (el.type === "number") || el.dataset.dtype === "Number" ) v = Number(v);
    if ( el.name.startsWith("palette.") ) {
      item.palette[Number(el.name.slice(8))] = v;
    } else foundry.utils.setProperty(item, el.name, v);
    this.#draft[this.#tab] = NORMALIZE[this.#tab]({...item, builtin: item.builtin, category: item.category});
    this.#draft[this.#tab].id = item.id;
    this.#dirty[this.#tab] = true;
    return true;
  }

  #onInput(event) {
    const el = event.target;
    if ( el.name === "search" ) {
      this.#search = el.value;
      const q = this.#search.trim().toLowerCase();
      for ( const card of this.element.querySelectorAll(".kpe-card") ) {
        card.hidden = !!q && !card.dataset.search.toLowerCase().includes(q);
      }
      return;
    }
    if ( !this.#read(el) ) return;
    // Sliders update their read-out and the preview without a full render
    const out = el.closest(".kfp-range")?.querySelector("output");
    if ( out ) out.textContent = fmt(Number(el.value), Number(el.step) || 1);
    this.element.querySelector(".kpe-save")?.classList.add("kpe-dirty");
    this.#showPreview();
  }

  #onChange(event) {
    const el = event.target;
    if ( (el.type === "range") || (el.name === "search") ) return;
    if ( el.name === "moldShape" ) {
      if ( el.value ) this.#mold.shape(el.value);
      return;
    }
    if ( el.name?.startsWith("col.stops.") ) return this.#collision.stops(Number(el.name.slice(10)), el.value);
    if ( !this.#read(el) ) return;
    if ( el.name === "kind" ) {
      // A new kind starts from that kind's look
      const item = this.#current();
      this.#draft.particles = normalizePreset({...item, look: undefined});
      this.#draft.particles.id = item.id;
    }
    this.render();
  }

  /** New collision lines for the particle being edited (saved with it). */
  #setCollision(collision, final) {
    const item = this.#current("particles");
    if ( !item ) return;
    item.collision = collision;
    this.#dirty.particles = true;
    this.element?.querySelector(".kpe-save")?.classList.add("kpe-dirty");
    if ( final ) this.render();
  }

  /** A new outline for the particle being edited (shown at once; the app catches up when the gesture ends). */
  #setOutline(outline, final) {
    const item = this.#current("particles");
    if ( !item ) return;
    item.outline = outline;
    this.#dirty.particles = true;
    this.#preview.showParticle(item);
    this.element?.querySelector(".kpe-save")?.classList.add("kpe-dirty");
    if ( final ) this.render();
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  /**
   * Effects: put the effect's motion (its animator template) on the map to reshape by hand. Saving it as a template
   * in the animator makes it this effect's motion.
   */
  static async #onShapeMotion() {
    const effect = this.#current("effects");
    const kaa = game.modules.get(ANIMATOR_ID)?.active ? game.modules.get(ANIMATOR_ID).api : null;
    if ( !effect?.animation || (typeof kaa?.editTemplate !== "function") ) return;
    this.#motionWatch = {id: effect.id, name: effect.name, known: new Set(kaa.templates().map(t => t.id))};
    const anim = await kaa.editTemplate(effect.animation, {tokens: selectedTokens()});
    if ( !anim ) {
      this.#motionWatch = null;
      return;
    }
    // (The map is yours while you shape it; the studio opens again as it was)
    closeForMapWork(this);
    ui.notifications.info("KPE.Info.ShapeMotion", {localize: true});
  }

  /** Save this tab's designs of your own to a file. */
  static #onExport() {
    downloadDesigns([this.#tab]);
  }

  /** Add the designs in a file to the library. */
  static #onImport() {
    chooseImport();
  }

  /** The animator's templates changed: a new one saved from the motion being shaped becomes the effect's motion. */
  #onTemplatesChanged() {
    const watch = this.#motionWatch;
    const kaa = game.modules.get(ANIMATOR_ID)?.api;
    if ( !watch || !kaa ) return;
    const added = kaa.templates().find(t => !watch.known.has(t.id));
    if ( !added ) return;
    this.#motionWatch = null;
    const item = this.#draft.effects;
    // (Only if the same effect is still being edited)
    if ( !item || (item.id ? (item.id !== watch.id) : (item.name !== watch.name)) ) return;
    item.animation = added.id;
    this.#dirty.effects = true;
    ui.notifications.info(loc("KPE.Info.MotionLinked", {name: added.name}));
    this.render();
  }

  /** Walls: add a line beside the wall or a star across it. */
  static #onAddLayer(_event, target) {
    const item = this.#current("walls");
    if ( !item || (item.look.layers.length >= MAX_LAYERS) ) return;
    item.look.layers.push(normalizeLayer({kind: target.dataset.kind}));
    this.#dirty.walls = true;
    this.render();
  }

  static #onRemoveLayer(_event, target) {
    const item = this.#current("walls");
    if ( !item ) return;
    item.look.layers.splice(Number(target.dataset.layer), 1);
    this.#dirty.walls = true;
    this.render();
  }

  static #onMold(_event, target) {
    if ( this.#mold.action(target.dataset.action) ) this.render();
  }

  static #onPart(_event, target) {
    this.#part = target.dataset.part in PARTS ? target.dataset.part : "look";
    this.#collision.selected = -1;
    this.render();
  }

  static #onCollision(_event, target) {
    if ( this.#collision.action(target.dataset.action, target) ) this.render();
  }

  static #onTab(_event, target) {
    this.#tab = target.dataset.tab;
    this.render();
  }

  static #onCategory(_event, target) {
    this.#category[this.#tab] = target.dataset.category;
    this.render();
  }

  static async #onSelect(_event, target) {
    const id = target.closest("[data-id]").dataset.id;
    if ( this.#dirty[this.#tab] && !(await this.#confirmDiscard()) ) return;
    State.select(this.#tab, id);
    this.#draft[this.#tab] = null;
    this.render();
  }

  async #confirmDiscard() {
    return DialogV2.confirm({window: {title: loc("KPE.Studio.UnsavedTitle")}, content: `<p>${loc("KPE.Studio.UnsavedText")}</p>`});
  }

  static #onNew() {
    const base = {particles: {name: loc("KPE.Studio.NewParticle"), kind: "orb", palette: PALETTE_PRESETS.arcane},
      emitters: {name: loc("KPE.Studio.NewEmitter"), particle: "inherit"}, effects: {name: loc("KPE.Studio.NewEffect")},
      walls: {name: loc("KPE.Studio.NewWall"), look: {style: "fire"}}}[this.#tab];
    this.#draft[this.#tab] = NORMALIZE[this.#tab]({...base, seed: Math.floor(Math.random() * 99999)});
    this.#dirty[this.#tab] = true;
    this.#category[this.#tab] = "mine";
    this.render();
  }

  /** Save the changes: to the user's own item, or to a built-in (for this world; Reset brings back the original). */
  static async #onSave() {
    const item = this.#current();
    if ( !item ) return;
    const saved = await Library.save(this.#tab, item);
    State.select(this.#tab, saved.id);
    this.#draft[this.#tab] = null;
    if ( !saved.builtin ) this.#category[this.#tab] = "mine";
    ui.notifications.info(loc("KPE.Info.Saved", {name: saved.name}));
    this.render();
  }

  /** Bring back a built-in as it ships. */
  static async #onReset() {
    const item = this.#current();
    if ( !item?.builtin || !Library.edited(this.#tab, item.id) ) return;
    const ok = await DialogV2.confirm({window: {title: loc("KPE.Common.Reset")},
      content: `<p>${loc("KPE.Studio.ResetText", {name: `<strong>${foundry.utils.escapeHTML(item.name)}</strong>`})}</p>`});
    if ( !ok ) return;
    await Library.reset(this.#tab, item.id);
    this.#draft[this.#tab] = null;
    this.#dirty[this.#tab] = false;
    this.render();
  }

  static async #onSaveCopy() {
    const item = this.#current();
    if ( !item ) return;
    const saved = await Library.save(this.#tab, {...item, id: null, name: item.builtin ? item.name : loc("KPE.Studio.CopyName", {name: item.name})}, {copy: true});
    State.select(this.#tab, saved.id);
    this.#draft[this.#tab] = null;
    this.#category[this.#tab] = "mine";
    this.render();
  }

  static async #onDelete() {
    const item = this.#current();
    if ( !item || item.builtin ) return;
    const ok = await DialogV2.confirm({window: {title: loc("KPE.Common.Delete")},
      content: `<p>${loc("KPE.Studio.DeleteText", {name: `<strong>${foundry.utils.escapeHTML(item.name)}</strong>`})}</p>`});
    if ( !ok ) return;
    await Library.delete(this.#tab, item.id);
    State.select(this.#tab, null);
    this.#draft[this.#tab] = null;
    this.render();
  }

  static #onRandomSeed() {
    const item = this.#current();
    if ( !item ) return;
    item.seed = Math.floor(Math.random() * 99999);
    this.#dirty[this.#tab] = true;
    this.render();
  }

  static #onPalette(_event, target) {
    const item = this.#current();
    const colors = PALETTE_PRESETS[target.dataset.palette];
    if ( !item || !colors ) return;
    item.palette = [...colors];
    this.#dirty[this.#tab] = true;
    this.render();
  }

  /** Particles: the place tool spawns the edited look where you click. */
  static #onSpawnTool() {
    State.useDraft("particles", this.#current("particles"));
    game.modules.get(HUB_ID)?.api.activateTool("kpePlace");
    closeForMapWork(this);
    ui.notifications.info("KPE.Info.ClickToPlace", {localize: true});
  }

  static async #onAttachAura() {
    const tokens = selectedTokens();
    if ( !tokens.length ) return ui.notifications.warn("KPE.Warn.SelectTokens", {localize: true});
    await this.api.attachAura(tokens, this.#current("particles"));
  }

  static async #onRemoveAuras() {
    const tokens = selectedTokens();
    if ( !tokens.length ) return ui.notifications.warn("KPE.Warn.SelectTokens", {localize: true});
    await this.api.removeAuras(tokens);
  }

  static async #onBake() {
    const path = await bake(this.#current("particles"));
    ui.notifications.info(loc("KPE.Info.Baked", {path}));
  }

  static async #onAttachEmitter() {
    const tokens = selectedTokens();
    if ( !tokens.length ) return ui.notifications.warn("KPE.Warn.SelectTokens", {localize: true});
    await this.api.addEmitter(tokens, this.#current("emitters"));
  }

  static async #onRemoveEmitters() {
    const tokens = selectedTokens();
    if ( !tokens.length ) return ui.notifications.warn("KPE.Warn.SelectTokens", {localize: true});
    await this.api.removeEmitters(tokens);
  }

  static #onPlaceEmitter() {
    State.useDraft("emitters", this.#current("emitters"));
    game.modules.get(HUB_ID)?.api.activateTool("kpeEmitter");
    closeForMapWork(this);
    ui.notifications.info("KPE.Info.ClickToPlace", {localize: true});
  }

  /** Try a burst on this screen only (on the selected token, or the middle of the view). */
  static #onBurst() {
    const t = selectedTokens()[0];
    const point = t ? t.center : {x: canvas.stage.pivot.x, y: canvas.stage.pivot.y};
    const emitter = Library.get("emitters", this.#current("emitters"));
    if ( !emitter ) return;
    Emitters.playBurst({emitter, point: {x: point.x, y: point.y}, source: t?.document.getFlag(MODULE_ID, "particle")?.preset,
      sceneId: canvas.scene?.id});
  }

  static #onWallPalette(_event, target) {
    const item = this.#current("walls");
    const colors = PALETTE_PRESETS[target.dataset.palette];
    if ( !item || !colors ) return;
    item.look.palette = [...colors];
    this.#dirty.walls = true;
    this.render();
  }

  /** The wall look being edited (as it is, unsaved changes included). */
  #wallPreset() {
    const item = this.#current("walls");
    if ( !item ) return null;
    return item.builtin && !this.#dirty.walls ? item.id : item;
  }

  /** Draw walls with this effect: Foundry's own wall tool, or a shape dragged on the map. */
  static #onDrawWall() {
    const preset = this.#wallPreset();
    if ( preset && WallShapeTool.start(preset, this.#wallTool) ) closeForMapWork(this);
  }

  /** Put this effect on the walls selected on the Walls layer. */
  static async #onApplyWall() {
    const preset = this.#wallPreset();
    const walls = (canvas.walls?.controlled ?? []).map(w => w.document);
    if ( !walls.length ) return ui.notifications.warn("KPE.Warn.SelectWalls", {localize: true});
    if ( preset ) await Walls.apply(preset, walls);
  }

  static #onOpenWalls() {
    this.api.openWalls();
  }

  static async #onCast() {
    const effect = this.#current("effects");
    if ( !effect ) return;
    // A spot to pick, or targets still to pick: the Cast tool takes over (right-click tokens to target them)
    const pick = (effect.spawnAt === "point") || (!game.user.targets?.size && effectNeedsTargets(effect));
    if ( pick ) {
      State.useDraft("effects", effect);
      game.modules.get(HUB_ID)?.api.activateTool("kpeCast");
      closeForMapWork(this);
      ui.notifications.info(effect.spawnAt === "point" ? "KPE.Info.ClickToCast" : "KPE.Info.PickTargets", {localize: true});
      return;
    }
    await this.api.cast(effect);
  }
}

registerView("library", ParticleStudio);
