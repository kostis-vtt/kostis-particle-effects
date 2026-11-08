// What the module's windows share. The studio, the scene's particles and its effect walls are one window with three
// views: they share a place and a size, and switching hands over from one to the next (each keeps what you were
// doing). They close when you go to work on the map (placing a particle, an emitter, a cast, drawing walls), remember
// their size and place, never redraw under an open dropdown, and have a Help panel and the History button.

import {HUB_ID} from "./const.js";

/* -------------------------------------------- */
/*  Out of the way while you work on the map    */
/* -------------------------------------------- */

/**
 * Close a window as you go to work on the map: the whole map is free. It keeps what you were doing (unsaved edits
 * included) for when you open it again from the controls.
 */
export function closeForMapWork(app) {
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
export const VIEWS = {
  library: {label: "Studio", icon: "fa-solid fa-wand-sparkles", hint: "Every look, emitter, effect and wall style: make and change them, and drag them onto the map"},
  scene: {label: "Scene particles", icon: "fa-solid fa-list-check", hint: "Every particle on this scene (and tokens wearing auras or emitters): change them"},
  walls: {label: "Effect walls", icon: "fa-solid fa-road-barrier", hint: "Every effect wall on this scene: draw new ones, change them", gm: true}
};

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
  for ( const Other of viewApps.values() ) {
    const inst = Other.instance;
    if ( inst && (inst !== app) && !inst.rendered ) inst.discard?.();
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
