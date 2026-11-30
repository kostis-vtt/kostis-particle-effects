// What the module's windows share. The studio, the scene's particles and its effect walls are one window with three
// views: they share a place and a size, and switching hands over from one to the next (each keeps what you were
// doing). They close when you go to work on the map (placing a particle, an emitter, a cast, drawing walls), remember
// their size and place, never redraw under an open dropdown, and have a Help panel and the History button.

import {HUB_ID} from "./const.js";
import {selectedTokens} from "./selection.js";
import {localized} from "./i18n.js";
import {VIEW_SECTIONS, openGuide} from "./manual.js";

/* -------------------------------------------- */
/*  Out of the way while you work on the map    */
/* -------------------------------------------- */

/**
 * Close a window as you go to work on the map: the whole map is free. It keeps what you were doing (unsaved edits
 * included) for when you open it again from the controls.
 */
/** The view closed for map work last (it comes back when the map tool is put away), or null. */
let mapWorkView = null;

/** The map tool was put away (its guide's Done): the view that went away for it comes back, as it was. */
export function reopenAfterMapWork() {
  const key = mapWorkView;
  mapWorkView = null;
  const App = key ? viewApps.get(key) : null;
  if ( App?.instance && !App.instance.rendered ) showView(key);
}

export function closeForMapWork(app) {
  for ( const [key, App] of viewApps ) if ( app instanceof App ) mapWorkView = key;
  if ( !app?.rendered ) return;
  Promise.resolve(app.close({mapWork: true})).catch(() => null);
}

/* -------------------------------------------- */
/*  One window, three views                     */
/* -------------------------------------------- */

/** Where the window's views remember their place and size (one for all three). */
export const WINDOW_KEY = "kpe-window";

const VIEW_STORE = "kpe-window-view";

/** The views of the Particle Effects window. */
export const VIEWS = localized({
  library: {label: "KPE.View.Library", icon: "fa-solid fa-wand-sparkles", hint: "KPE.View.LibraryHint"},
  scene: {label: "KPE.View.Scene", icon: "fa-solid fa-list-check", hint: "KPE.View.SceneHint"},
  walls: {label: "KPE.View.Walls", icon: "fa-solid fa-road-barrier", hint: "KPE.View.WallsHint", gm: true}
});

/** The app of each view (registered by the apps themselves). */
const viewApps = new Map();

export function registerView(key, App) {
  viewApps.set(key, App);
}

function lastView() {
  try {
    const v = globalThis.localStorage?.getItem(VIEW_STORE);
    return v in VIEWS ? v : null;
  } catch(err) {
    return null;
  }
}

/**
 * Show a view of the Particle Effects window (the one last used when none is given). The view shown now hands over
 * its place and size, and closes (keeping what you were doing in it).
 * @param {string} [key]       library, scene or walls
 * @param {object} [options]   Passed to the view's open() (tab, tokens, wall…)
 */
export function showView(key, options={}) {
  mapWorkView = null;
  if ( !(key in VIEWS) ) key = lastView() ?? "library";
  if ( VIEWS[key].gm && !game.user.isGM ) key = "library";
  const App = viewApps.get(key);
  if ( !App ) return null;
  let position = null;
  for ( const [k, Other] of viewApps ) {
    const inst = Other.instance;
    if ( (k === key) || !inst?.rendered ) continue;
    position = {...inst.position};
    Promise.resolve(inst.close({mapWork: true})).catch(() => null);
  }
  try {
    globalThis.localStorage?.setItem(VIEW_STORE, key);
  } catch(err) {
    // (Not remembered: the window opens on the studio next time)
  }
  return App.open({...options, position: position ?? undefined});
}

/**
 * The window was closed for good: the views kept behind the one shown (closed for switching, with their unsaved
 * edits still previewed on the map) are let go too.
 */
export function discardOtherViews(app) {
  mapWorkView = null;
  const NONE = foundry.applications?.api?.ApplicationV2?.RENDER_STATES?.NONE ?? 0;
  for ( const Other of viewApps.values() ) {
    const inst = Other.instance;
    // (Not one being opened this moment: it is the window now)
    if ( inst && (inst !== app) && !inst.rendered && !((inst.state ?? NONE) > NONE) ) inst.discard?.();
  }
}

/** Fields where something is typed or dragged (a redraw would throw it away). */
const NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset", "color", "file", "image"]);

const waiting = new WeakSet();

/**
 * Redraw a window for a change made elsewhere (another user, the map), without throwing away what is being typed or
 * dragged in it: while one of its fields is in use, the redraw waits until that field is left.
 */
export function refreshSoon(app) {
  if ( !app?.rendered ) return;
  const el = app.element;
  const active = globalThis.document?.activeElement;
  const editing = !!active && !!el?.contains?.(active) && ((active.tagName === "TEXTAREA") || (active.tagName === "SELECT")
    || ((active.tagName === "INPUT") && !NOT_TYPED.has(active.type)));
  if ( !editing ) return app.render();
  if ( waiting.has(app) ) return;
  waiting.add(app);
  active.addEventListener("blur", () => {
    waiting.delete(app);
    if ( app.rendered ) app.render();
  }, {once: true});
}

/** How many tokens are selected and targeted, shown in place (elements marked data-count="selected" or "targets"). */
export function showCounts(app) {
  const el = app?.rendered ? app.element : null;
  if ( !el?.querySelectorAll ) return;
  const n = {selected: selectedTokens().length, targets: game.user.targets?.size ?? 0};
  for ( const s of el.querySelectorAll("[data-count]") ) {
    if ( s.dataset.count in n ) s.textContent = String(n[s.dataset.count]);
  }
}

/** The view buttons at the top of each view. */
export function viewsContext(current) {
  return Object.entries(VIEWS).filter(([, v]) => !v.gm || game.user.isGM)
    .map(([key, v]) => ({key, ...v, active: key === current}));
}

/** The Help panel is open (in every view, until closed). */
export const help = {open: false};

/** The view buttons' actions (every view's DEFAULT_OPTIONS.actions spreads these in). */
export const VIEW_ACTIONS = {
  switchView(_event, target) {
    showView(target.dataset.view);
  },
  toggleHelp() {
    help.open = !help.open;
    this.render();
  },
  openHistory() {
    game.modules.get(HUB_ID)?.api?.openHistory?.();
  },
  /** The Help panel's "Open the guide": the family's guide, at the section for this view. */
  openGuide(_event, target) {
    openGuide(VIEW_SECTIONS[target?.dataset?.view] ?? VIEW_SECTIONS.library);
  },
  async undo() {
    await game.modules.get(HUB_ID)?.api?.history?.undo();
    this.render();
  }
};

/* -------------------------------------------- */
/*  Size and place                              */
/* -------------------------------------------- */

const STORE = "kostis-windows";

function stored() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(STORE) ?? "{}") ?? {};
  } catch(err) {
    return {};
  }
}

/** Where a window was left last time in this browser ({left, top, width, height}), to open it there again. */
export function savedPosition(id) {
  const p = stored()[id];
  const out = {};
  for ( const k of ["left", "top", "width", "height"] ) if ( Number.isFinite(p?.[k]) ) out[k] = p[k];
  return out;
}

/** Remember where a window is now (under `key`: views of one window share theirs). */
export function savePosition(app, key=app?.id) {
  const {left, top, width, height} = app?.position ?? {};
  if ( !key || ![left, top, width, height].every(Number.isFinite) ) return;
  try {
    const all = stored();
    all[key] = {left, top, width, height};
    globalThis.localStorage?.setItem(STORE, JSON.stringify(all));
  } catch(err) {
    // (Storage can be unavailable, e.g. in a private window: the window just opens where it always did)
  }
}

const timers = new WeakMap();

/** Remember where a window is once it has stopped moving. */
export function rememberPosition(app, key=app?.id) {
  clearTimeout(timers.get(app));
  timers.set(app, setTimeout(() => savePosition(app, key), 400));
}

/* -------------------------------------------- */
/*  Not under an open dropdown                  */
/* -------------------------------------------- */

/**
 * Keeps a window from redrawing while one of its dropdowns is open (the redraw would snap it shut): the redraw waits
 * until a choice is made or the dropdown is left.
 */
export class ChoiceGuard {
  #open = false;

  #waiting = false;

  /** @param {() => void} redraw   How the window redraws when it may again */
  constructor(redraw) {
    this.redraw = redraw;
  }

  /** Watch a window's element (once, after its first render). */
  watch(element) {
    element.addEventListener("pointerdown", event => {
      if ( event.target?.closest?.("select") ) this.#open = true;
    }, true);
    element.addEventListener("change", event => {
      if ( event.target?.tagName === "SELECT" ) this.#open = false;
    }, true);
    element.addEventListener("focusout", event => {
      if ( event.target?.tagName !== "SELECT" ) return;
      this.#open = false;
      if ( !this.#waiting ) return;
      this.#waiting = false;
      this.redraw();
    }, true);
  }

  /** Should a redraw wait? (It happens once the dropdown is closed.) */
  hold() {
    if ( !this.#open ) return false;
    this.#waiting = true;
    return true;
  }
}

/* -------------------------------------------- */
/*  What every view shares                      */
/* -------------------------------------------- */

/**
 * What every view of the Particle Effects window shares: one place and size for all of them, redraws held while a
 * dropdown is open, and how it closes. Closed for map work it is kept as it is (opened again just as it was); closed
 * for good it is let go, with the views kept behind it. A view adds its own clean-up in `_onViewClose` (every close) and
 * `discard` (closed for good).
 */
export const WindowView = Base => class extends Base {
  /** This view's window, open or kept (each view class has its own). */
  static _view = null;

  static get instance() {
    return Object.hasOwn(this, "_view") ? this._view : null;
  }

  /**
   * Show this view: the window kept from before, or a new one where the window was last.
   * @param {object|null} [position]   Where it goes (in the place of the view it replaces)
   * @param {(app) => void} [prepare]  Set it up before it is drawn
   */
  static show(position, prepare) {
    // (Being closed for good this moment: a new window, not the one going away)
    if ( this.instance?.closingForGood ) this._view = null;
    if ( !this.instance ) this._view = new this({position: position ?? savedPosition(WINDOW_KEY)});
    const app = this._view;
    prepare?.(app);
    // (A view kept while another was shown is closed: it takes its place as it is drawn)
    app.render({force: true, ...(position ? {position} : {})});
    return app;
  }

  #choices = new ChoiceGuard(() => this.render());

  #forGood = false;

  /** It is closing for good right now (its close is still under way). */
  get closingForGood() {
    const closing = this.constructor.RENDER_STATES?.CLOSING;
    return this.#forGood && (closing !== undefined) && (this.state === closing);
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#choices.watch(this.element);
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // Icon-only buttons say what they do to screen readers too (their tooltip)
    for ( const b of this.element?.querySelectorAll?.("button[data-tooltip]:not([aria-label])") ?? [] ) {
      if ( !b.textContent.trim() ) b.setAttribute("aria-label", b.dataset.tooltip);
    }
  }

  /** @override */
  render(options, _options) {
    // Never under an open dropdown (it would snap shut): the redraw follows once a choice is made
    const force = (options === true) || options?.force;
    if ( this.rendered && !force && this.#choices.hold() ) return Promise.resolve(this);
    return super.render(options, _options);
  }

  /** @override */
  setPosition(position) {
    const out = super.setPosition(position);
    rememberPosition(this, WINDOW_KEY);
    return out;
  }

  /** @override */
  async close(options={}) {
    this.#forGood = !options?.mapWork;
    return super.close(options);
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    savePosition(this, WINDOW_KEY);
    this._onViewClose(options);
    if ( options?.mapWork ) return;
    this.discard();
    discardOtherViews(this);
  }

  /**
   * The view's own clean-up when it closes (previews drawn in it). (Not Foundry's `_tearDown`: that one removes the
   * window, and a view that replaced it left a collapsed, blank window behind.)
   */
  _onViewClose(_options) {}

  /** The window was closed for good: let it go (a view also drops its unsaved edits and their map previews). */
  discard() {
    if ( this.constructor._view === this ) this.constructor._view = null;
  }
};

/* -------------------------------------------- */
/*  Editors shared by the views                 */
/* -------------------------------------------- */

/** The look's settings, in the groups both editors show them in. */
export const LOOK_GROUPS = localized([
  {label: "KPE.LookGroup.Body", keys: ["size", "shape"]},
  {label: "KPE.LookGroup.Pattern", keys: ["scale", "detail", "warp", "veins"]},
  {label: "KPE.LookGroup.Motion", keys: ["swirl", "spin", "pulse", "pulseRate"]},
  {label: "KPE.LookGroup.Light", keys: ["glow", "core", "rim", "sparkle", "alpha"]}
]);

/** A record's entries as select options ({key: label} or {key: {label}}). */
export const selectOptions = (record, value) => Object.entries(record).map(([k, v]) => ({value: k, label: v.label ?? v, selected: k === value}));

/** A slider's value as shown next to it (as many decimals as its step has). */
export const fmt = (v, step) => (step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step >= 0.1 ? 1 : 2));
