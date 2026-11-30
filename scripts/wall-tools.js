// Effects on Foundry's walls, from the Walls controls: paint an effect on the walls you draw (with Foundry's own
// wall tool, any kind of wall: walls drawn end to end share one effect), give the selected walls an effect or take it
// off, and an Effect field in each wall's settings. Also a tool in the Kostis's Flying Paths controls that draws new
// walls as a rectangle, a circle or freehand, with an effect on them.

import {FLAG_WALL_EFFECT, HUB_ID, MODULE_ID} from "./const.js";
import {Library} from "./library.js";
import {Walls} from "./walls-api.js";
import {sceneWalls, wallsOf} from "./effect-walls.js";
import {simplifyPath} from "./wall-geometry.js";
import {drawSnapMark, snapOption, snapPoint} from "./snap.js";
import {loc, localized} from "./i18n.js";

const {DialogV2} = foundry.applications.api;
const hub = () => game.modules.get(HUB_ID)?.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** Ask which wall effect to draw, and as what shape. Resolves to {preset, shape}, or null if the dialog is closed. */
async function pickWallShape({preset=null, shape="rect"}={}) {
  const presets = Library.all("walls");
  const options = presets.map(p => `<option value="${esc(p.id)}" ${p.id === preset ? "selected" : ""}>${esc(p.name)}${p.builtin ? "" : " ★"}</option>`).join("");
  const shapes = Object.entries(WALL_SHAPES).filter(([k]) => k !== "walls")
    .map(([k, s]) => `<option value="${k}" ${k === shape ? "selected" : ""}>${esc(s.label)}</option>`).join("");
  const content = `<div class="form-group"><label>${esc(loc("KPE.WallConfig.Effect"))}</label><div class="form-fields"><select name="preset">${options}</select></div></div>
    <div class="form-group"><label>${esc(loc("KPE.WallTools.Shape"))}</label><div class="form-fields"><select name="shape">${shapes}</select></div>
    <p class="hint">${esc(loc("KPE.Info.WallShapeHint"))}</p></div>`;
  try {
    return await DialogV2.prompt({window: {title: loc("KPE.Tools.WallShape")}, content, rejectClose: false,
      ok: {label: loc("KPE.WallTools.Draw"), icon: "fa-solid fa-pen", callback: (_event, button) => ({preset: button.form.elements.preset.value,
        shape: button.form.elements.shape.value})}}) ?? null;
  } catch(err) {
    return null;
  }
}

/** Ask which wall effect to use. Resolves to a preset id, or null if the dialog is closed. */
export async function pickWallEffect({title=null, current=null, hint=""}={}) {
  const presets = Library.all("walls");
  if ( !presets.length ) return null;
  const options = presets.map(p => `<option value="${esc(p.id)}" ${p.id === current ? "selected" : ""}>${esc(p.name)}${p.builtin ? "" : " ★"}</option>`).join("");
  const content = `<div class="form-group"><label>${esc(loc("KPE.WallConfig.Effect"))}</label><div class="form-fields"><select name="preset">${options}</select></div>
    ${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
  try {
    return await DialogV2.prompt({window: {title: title ?? loc("KPE.WallTools.WallEffect")}, content, rejectClose: false,
      ok: {label: loc("KPE.WallTools.UseIt"), icon: "fa-solid fa-check", callback: (_event, button) => button.form.elements.preset.value}}) ?? null;
  } catch(err) {
    return null;
  }
}

/* -------------------------------------------- */
/*  Painting the walls you draw                 */
/* -------------------------------------------- */

let serial = 0;

/** Places in draw order (a wall drawn later continues the run). */
const nextOrder = () => (Date.now() * 100) + ((serial++) % 100);

const sameEnd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;

export class WallPainter {
  /** {preset, sceneId, effects: Set} while walls you draw get an effect. */
  static #armed = null;

  static get armed() {
    return this.#armed;
  }

  /** Start painting an effect on the walls you draw on the viewed scene. */
  static arm(presetRef) {
    const preset = Library.get("walls", presetRef);
    if ( !preset || !canvas.scene ) return null;
    this.#armed = {preset, sceneId: canvas.scene.id, effects: new Set(), recent: []};
    return this.#armed;
  }

  static disarm() {
    this.#armed = null;
  }

  /** Foundry is about to make a wall: one you draw gets the effect (the effect of a wall it meets end to end, or a new one). */
  static onPreCreate(doc, data, _options, userId) {
    const a = this.#armed;
    if ( !a || (userId !== game.user.id) || (doc.parent?.id !== a.sceneId) ) return;
    // Walls this module makes carry their own flags
    if ( data.flags?.[MODULE_ID] ) return;
    const scene = doc.parent;
    const c = data.c ?? doc.c;
    if ( !c ) return;
    let id = null;
    // Walls painted this time, made already or still being made with this one (several at once: a paste)
    const now = Date.now();
    a.recent = a.recent.filter(r => now - r.at < 5000);
    const painted = [...scene.walls].map(w => ({c: w.c, id: w.getFlag(MODULE_ID, FLAG_WALL_EFFECT)?.id}))
      .filter(w => w.id && a.effects.has(w.id)).concat(a.recent);
    for ( const w of painted ) {
      const ends = [[w.c[0], w.c[1]], [w.c[2], w.c[3]]];
      if ( ends.some(e => sameEnd(e, [c[0], c[1]]) || sameEnd(e, [c[2], c[3]])) ) {
        id = w.id;
        break;
      }
    }
    if ( !id ) {
      id = foundry.utils.randomID(10);
      a.effects.add(id);
      // (Stored as the wall is made; until it is, the wall shows plain)
      Walls.create({preset: a.preset, source: {kind: "walls"}}, {scene, record: false, id})
        .catch(err => console.error(`${MODULE_ID} | wall effect`, err));
    }
    a.recent.push({c: [...c], id, at: now});
    doc.updateSource({flags: {[MODULE_ID]: {[FLAG_WALL_EFFECT]: {id, order: nextOrder()}}}});
  }
}

/* -------------------------------------------- */
/*  The Walls controls                          */
/* -------------------------------------------- */

const selectedWalls = () => (canvas.walls?.controlled ?? []).map(w => w.document).filter(Boolean);

/** Turn the painting toggle off in the controls (after a cancelled choice). */
function untoggle() {
  setTimeout(() => {
    const tool = ui.controls?.controls?.walls?.tools?.kpeWallPaint;
    if ( tool ) tool.active = false;
    ui.controls?.render?.();
  }, 0);
}

/** Where the Walls controls' cards send you for more: the family's guide, at Effects on walls (a hub that has it). */
const guideItem = () => (hub()?.manual ? [{heading: loc("KPE.Manual.ClipHeading"), content: esc(loc("KPE.Manual.WallsClip"))}] : []);

/** Add this module's tools to Foundry's Walls controls (getSceneControlButtons). */
export function addWallControls(controls) {
  const walls = controls?.walls;
  if ( !walls?.tools || !game.user.isGM ) return;
  walls.tools.kpeWallPaint = {
    name: "kpeWallPaint", order: 20, title: "KPE.Tools.WallPaint", icon: "fa-solid fa-fire-flame-curved",
    toggle: true, active: !!WallPainter.armed,
    toolclip: {heading: "KPE.Tools.WallPaint", items: [
      {paragraph: loc("KPE.WallTools.PaintClip")},
      {heading: loc("KPE.WallTools.PaintClipJoined"), content: esc(loc("KPE.WallTools.PaintClipJoinedText"))},
      {heading: loc("KPE.WallTools.PaintClipOff"), content: esc(loc("KPE.WallTools.PaintClipOffText"))},
      ...guideItem()
    ]},
    onChange: async (_event, active) => {
      if ( !active ) {
        WallPainter.disarm();
        return;
      }
      const id = await pickWallEffect({title: loc("KPE.Tools.WallPaint"), current: WallPainter.armed?.preset.id,
        hint: loc("KPE.Info.WallPaintHint")});
      if ( !id ) {
        WallPainter.disarm();
        return untoggle();
      }
      WallPainter.arm(id);
      // Straight to Foundry's wall tool
      ui.controls?.activate?.({control: "walls", tool: "wall"});
      ui.notifications.info("KPE.Info.WallPaint", {localize: true});
    }
  };
  walls.tools.kpeWallApply = {
    name: "kpeWallApply", order: 21, title: "KPE.Tools.WallApply", icon: "fa-solid fa-wand-magic-sparkles", button: true,
    toolclip: {heading: "KPE.Tools.WallApply", items: [
      {paragraph: loc("KPE.WallTools.ApplyClip")},
      {heading: loc("KPE.WallTools.ApplyClipOr"), content: esc(loc("KPE.WallTools.ApplyClipOrText"))},
      ...guideItem()
    ]},
    onChange: async () => {
      const docs = selectedWalls();
      if ( !docs.length ) return ui.notifications.warn("KPE.Warn.SelectWalls", {localize: true});
      const id = await pickWallEffect({title: loc("KPE.Tools.WallApplyCount", {count: docs.length})});
      if ( id ) await Walls.apply(id, docs);
    }
  };
  walls.tools.kpeWallUnapply = {
    name: "kpeWallUnapply", order: 22, title: "KPE.Tools.WallUnapply", icon: "fa-solid fa-eraser", button: true,
    toolclip: {heading: "KPE.Tools.WallUnapply", items: [{paragraph: loc("KPE.WallTools.UnapplyClip")}, ...guideItem()]},
    onChange: async () => {
      const docs = selectedWalls();
      if ( !docs.length ) return ui.notifications.warn("KPE.Warn.SelectWalls", {localize: true});
      await Walls.unapply(docs);
    }
  };
  walls.tools.kpeWallManager = {
    name: "kpeWallManager", order: 23, title: "KPE.Tools.Walls", icon: "fa-solid fa-road-barrier", button: true,
    toolclip: {heading: "KPE.Tools.Walls", items: [{paragraph: loc("KPE.WallTools.ManagerClip")}, ...guideItem()]},
    onChange: () => game.modules.get(MODULE_ID).api.openWalls()
  };
}

/* -------------------------------------------- */
/*  A wall's own settings                       */
/* -------------------------------------------- */

/** An Effect field in Foundry's wall settings (not in the palette of new walls: there the toggle does it). */
export function addWallConfigField(app, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  const doc = app?.document;
  if ( !root || (doc?.documentName !== "Wall") || !doc.id || !doc.parent || !game.user.isGM ) return;
  if ( (app.options?.id === "wall-palette") || root.querySelector(".kpe-wall-effect") ) return;
  const scene = doc.parent;
  const mine = doc.getFlag(MODULE_ID, FLAG_WALL_EFFECT)?.id ?? null;
  const effects = sceneWalls(scene).filter(w => w.source.kind === "walls");
  const options = [`<option value="">${esc(loc("KPE.WallConfig.None"))}</option>`];
  if ( effects.length ) {
    options.push(`<optgroup label="${esc(loc("KPE.WallConfig.OnScene"))}">`
      + effects.map(w => `<option value="effect:${esc(w.id)}" ${w.id === mine ? "selected" : ""}>${esc(w.name)} (${wallsOf(w.id, scene).length})</option>`).join("")
      + "</optgroup>");
  }
  options.push(`<optgroup label="${esc(loc("KPE.WallConfig.New"))}">`
    + Library.all("walls").map(p => `<option value="preset:${esc(p.id)}">${esc(p.name)}</option>`).join("") + "</optgroup>");
  const field = document.createElement("fieldset");
  field.className = "kpe-wall-effect";
  field.innerHTML = `<legend>${esc(loc("KPE.WallConfig.Legend"))}</legend>
    <div class="form-group"><label>${esc(loc("KPE.WallConfig.Effect"))}</label>
    <div class="form-fields"><select data-kpe-effect>${options.join("")}</select></div>
    <p class="hint">${esc(loc("KPE.WallConfig.Hint"))}</p></div>`;
  const select = field.querySelector("select");
  select.addEventListener("change", async event => {
    event.stopPropagation();
    const v = select.value;
    if ( !v ) await Walls.unapply([doc]);
    else if ( v.startsWith("effect:") ) await Walls.join(v.slice(7), [doc]);
    else if ( v.startsWith("preset:") ) await Walls.apply(v.slice(7), [doc]);
  });
  const anchor = root.querySelector(".form-footer, footer") ?? null;
  const form = root.querySelector("form") ?? root;
  if ( anchor?.parentElement ) anchor.parentElement.insertBefore(field, anchor);
  else (root.querySelector(".window-content") ?? form).append(field);
}

/* -------------------------------------------- */
/*  Drawing new walls as a shape                */
/* -------------------------------------------- */

export const WALL_SHAPES = localized({
  walls: {label: "KPE.WallTools.ShapeWalls", icon: "fa-solid fa-block-brick"},
  points: {label: "KPE.WallTools.ShapePoints", icon: "fa-solid fa-share-nodes"},
  rect: {label: "KPE.WallTools.ShapeRect", icon: "fa-regular fa-square"},
  ellipse: {label: "KPE.WallTools.ShapeEllipse", icon: "fa-regular fa-circle"},
  freehand: {label: "KPE.WallTools.ShapeFreehand", icon: "fa-solid fa-signature"}
});

/**
 * The path a shape makes between two corners (a freehand stroke: its points), or null when it is too small.
 * @returns {{points: number[], closed: boolean}|null}
 */
export function shapePath(shape, a, b, {stroke=[], grid=100}={}) {
  if ( shape === "freehand" ) {
    if ( stroke.length < 2 ) return null;
    const flat = stroke.flatMap(p => [p.x, p.y]);
    const first = stroke[0];
    const last = stroke.at(-1);
    const closed = (stroke.length > 3) && (Math.hypot(last.x - first.x, last.y - first.y) < grid * 0.5);
    if ( closed ) flat.push(first.x, first.y);
    const pts = simplifyPath(flat, grid * 0.08);
    return pts.length >= 4 ? {points: pts, closed} : null;
  }
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  if ( ((x1 - x0) < grid * 0.25) || ((y1 - y0) < grid * 0.25) ) return null;
  if ( shape === "rect" ) return {points: [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0], closed: true};
  // An ellipse: about a wall every half square of its rim
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2;
  const ry = (y1 - y0) / 2;
  const rim = Math.PI * ((3 * (rx + ry)) - Math.sqrt(((3 * rx) + ry) * (rx + (3 * ry))));
  const n = Math.max(12, Math.min(64, Math.round(rim / (grid * 0.5))));
  const points = [];
  for ( let i = 0; i <= n; i++ ) {
    const t = (-Math.PI / 2) + ((Math.PI * 2 * (i % n)) / n);
    points.push(cx + (Math.cos(t) * rx), cy + (Math.sin(t) * ry));
  }
  return {points, closed: true};
}

/** Draw new walls with an effect: drag a rectangle, a circle or freehand, or click them point by point. */
export class WallShapeTool {
  static #options = {preset: null, shape: "rect"};

  /** Started with its options from a window (else picking the tool in the controls asks for them). */
  static #primed = false;

  /** A shape being dragged: {from, to, stroke}. */
  static #drag = null;

  /** Walls being clicked point by point: {points: [{x, y}], hover}. */
  static #points = null;

  /** Where the pointer is (snapped), before anything is drawn. */
  static #hover = null;

  static #graphics = null;

  /** Start drawing (from the effect walls manager or the studio). Foundry's wall tool is used for "walls". */
  static start(presetRef, shape) {
    const preset = Library.get("walls", presetRef);
    if ( !preset || !canvas.scene ) return false;
    if ( shape === "walls" ) {
      WallPainter.arm(preset);
      ui.controls?.activate?.({control: "walls", tool: "wall"});
      // Show the painting toggle on (without asking for the effect again)
      const tool = ui.controls?.controls?.walls?.tools?.kpeWallPaint;
      if ( tool ) tool.active = true;
      ui.controls?.render?.();
      ui.notifications.info("KPE.Info.WallPaint", {localize: true});
      return true;
    }
    this.#options = {preset, shape: shape in WALL_SHAPES ? shape : "rect"};
    this.#points = null;
    this.#primed = true;
    hub()?.activateTool("kpeWallShape");
    // (Already the active tool: nothing switches, so it isn't primed for long)
    setTimeout(() => {
      this.#primed = false;
    }, 500);
    hub()?.guide?.refresh();
    return true;
  }

  static get handlers() {
    return {
      activate: () => this.#activate(),
      deactivate: () => this.#cancel(),
      move: (event, p) => this.#move(event, p),
      click: (event, p) => this.#click(event, p),
      doubleClick: () => this.finish(false),
      rightClick: () => (this.#points ? this.finish(false) : this.#choose()),
      dragStart: (event, p) => this.#dragStart(event, p),
      dragMove: (event, p) => this.#dragMove(event, p),
      dragDrop: (event, p) => this.#dragDrop(event, p),
      dragCancel: () => this.#cancel()
    };
  }

  /** The tool's guide: what each click does, and buttons for everything. */
  static help() {
    const shape = this.#options.shape;
    const name = this.#options.preset?.name;
    const pts = this.#points?.points.length ?? 0;
    const lines = shape === "points" ? [
      {how: loc("KPE.WallTools.Guide.Click"), what: loc("KPE.WallTools.Guide.ClickWhat")},
      {how: loc("KPE.WallTools.Guide.ClickFirst"), what: loc("KPE.WallTools.Guide.ClickFirstWhat")},
      {how: loc("KPE.WallTools.Guide.Finish"), what: loc("KPE.WallTools.Guide.FinishWhat")}
    ] : [
      {how: loc("KPE.WallTools.Guide.Drag"), what: shape === "freehand" ? loc("KPE.WallTools.Guide.DragFreehand")
        : (shape === "ellipse" ? loc("KPE.WallTools.Guide.DragEllipse") : loc("KPE.WallTools.Guide.DragRect"))}
    ];
    lines.push({how: loc("KPE.WallTools.Guide.RightClick"), what: loc("KPE.WallTools.Guide.RightClickWhat")},
      {how: loc("KPE.WallTools.Guide.Snapping"), what: loc("KPE.WallTools.Guide.SnappingWhat")},
      {how: loc("KPE.WallTools.Guide.NewWalls"), what: loc("KPE.WallTools.Guide.NewWallsWhat")},
      {how: loc("KPE.Common.Undo"), what: loc("KPE.WallTools.Guide.UndoWhat")});
    const actions = this.#points ? [
      {label: loc("KPE.WallTools.Guide.FinishHere"), icon: "fa-solid fa-check", primary: true, disabled: pts < 2, run: () => this.finish(false)},
      {label: loc("KPE.WallTools.Guide.CloseRoom"), icon: "fa-solid fa-circle-notch", disabled: pts < 3, run: () => this.finish(true)},
      {label: loc("KPE.Common.Cancel"), icon: "fa-solid fa-xmark", run: () => this.#cancel()}
    ] : [
      {label: loc("KPE.WallTools.Guide.Choose"), icon: "fa-solid fa-sliders", primary: !name, run: () => this.#choose()}
    ];
    const ptsText = pts ? ` · ${loc(pts === 1 ? "KPE.WallTools.Guide.Point" : "KPE.WallTools.Guide.Points", {count: pts})}` : "";
    return {
      title: loc("KPE.WallTools.Guide.Title"), icon: "fa-solid fa-draw-polygon",
      intro: loc("KPE.WallTools.Guide.Intro"),
      status: name ? `${name} · ${WALL_SHAPES[shape]?.label ?? shape}${ptsText}` : loc("KPE.WallTools.Guide.ChooseFirst"),
      lines, actions, options: [snapOption()]
    };
  }

  /** Picked in the controls: asks which effect and shape the first time (the guide's button asks again). */
  static async #activate() {
    if ( this.#primed ) {
      this.#primed = false;
      return;
    }
    // (The canvas redrawing, a scene or level change, activates it again: keep what was chosen)
    if ( this.#options.preset ) return;
    const chosen = await this.#choose();
    if ( !chosen ) hub()?.activateTool("kfpSelect");
  }

  /** Which effect, and which shape? */
  static async #choose() {
    const choice = await pickWallShape({preset: this.#options.preset?.id ?? "builtin-wall-of-fire", shape: this.#options.shape});
    const preset = choice ? Library.get("walls", choice.preset) : null;
    if ( !preset ) return false;
    this.#options = {preset, shape: choice.shape in WALL_SHAPES ? choice.shape : "rect"};
    this.#points = null;
    hub()?.guide?.refresh();
    return true;
  }

  /** Corners and points snap to wall ends and the grid (freehand strokes don't). */
  static #snap(event, p) {
    if ( this.#options.shape === "freehand" ) return {x: p.x, y: p.y, snapped: null};
    return snapPoint(p, {event});
  }

  static #layer() {
    const overlay = hub()?.layer?.overlay(`${MODULE_ID}.wallShape`);
    if ( !overlay ) return null;
    if ( !this.#graphics || this.#graphics.destroyed || (this.#graphics.parent !== overlay) ) this.#graphics = overlay.addChild(new PIXI.Graphics());
    return this.#graphics;
  }

  static #path() {
    const d = this.#drag;
    return d ? shapePath(this.#options.shape, d.from, d.to, {stroke: d.stroke, grid: canvas.dimensions.size}) : null;
  }

  static #draw() {
    const g = this.#layer();
    if ( !g ) return;
    g.clear();
    const s = 1 / (canvas.stage.scale.x || 1);
    const color = Number.parseInt(String(this.#options.preset?.look?.palette?.[2] ?? "#ffb347").slice(1), 16) || 0xffb347;
    let P = this.#path()?.points ?? null;
    if ( this.#points ) {
      const list = [...this.#points.points, ...(this.#points.hover ? [this.#points.hover] : [])];
      P = list.flatMap(q => [q.x, q.y]);
    }
    if ( P && (P.length >= 4) ) {
      for ( const [width, c, alpha] of [[6, 0x000000, 0.35], [3, color, 0.95]] ) {
        g.lineStyle(width * s, c, alpha);
        g.moveTo(P[0], P[1]);
        for ( let i = 2; i < P.length; i += 2 ) g.lineTo(P[i], P[i + 1]);
      }
    }
    // The first point of walls clicked one by one: click it to close them into a room
    const first = this.#points?.points[0];
    if ( first ) {
      g.lineStyle(1.5 * s, 0xffe27a, 1);
      g.beginFill(0xffe27a, 0.35);
      g.drawCircle(first.x, first.y, 7 * s);
      g.endFill();
    }
    drawSnapMark(g, this.#points?.hover ?? this.#drag?.to ?? this.#hover);
  }

  /** The pointer moved: show where a point would go (and what it snaps to). */
  static #move(event, p) {
    const q = this.#snap(event, p);
    if ( this.#points ) this.#points.hover = q;
    else if ( !this.#drag ) this.#hover = q;
    this.#draw();
  }

  /** Point by point: each click adds a wall's end; the first point closes the walls. */
  static #click(event, p) {
    if ( (this.#options.shape !== "points") || !this.#options.preset ) return;
    const q = this.#snap(event, p);
    const list = this.#points?.points ?? [];
    const first = list[0];
    const reach = 10 / (canvas.stage.scale.x || 1);
    if ( first && (list.length >= 3) && (Math.hypot(p.x - first.x, p.y - first.y) <= reach) ) return this.finish(true);
    this.#points = {points: [...list, {x: q.x, y: q.y}], hover: null};
    this.#draw();
    hub()?.guide?.refresh();
  }

  /** Finish walls clicked point by point (closed into a room, or open). */
  static async finish(closed) {
    const d = this.#points;
    this.#points = null;
    this.#draw();
    hub()?.guide?.refresh();
    if ( !d || !this.#options.preset ) return;
    // (The clicks of a double-click land on the same spot: one point)
    const pts = d.points.filter((q, i) => (i === 0) || (Math.hypot(q.x - d.points[i - 1].x, q.y - d.points[i - 1].y) > 2));
    if ( pts.length < 2 ) return;
    const close = closed && (pts.length >= 3);
    const flat = [...pts, ...(close ? [pts[0]] : [])].flatMap(q => [q.x, q.y]);
    await Walls.build({preset: this.#options.preset}, [{points: flat, closed: close}]);
  }

  static #dragStart(event, p) {
    if ( this.#options.shape === "points" ) return;
    const q = this.#snap(event, p);
    this.#hover = null;
    this.#drag = {from: q, to: q, stroke: [{x: p.x, y: p.y}]};
  }

  static #dragMove(event, p) {
    const d = this.#drag;
    if ( !d ) return;
    d.to = this.#snap(event, p);
    const last = d.stroke.at(-1);
    if ( Math.hypot(p.x - last.x, p.y - last.y) > 4 ) d.stroke.push({x: p.x, y: p.y});
    this.#draw();
  }

  static async #dragDrop(event, p) {
    const d = this.#drag;
    if ( !d ) return;
    d.to = this.#snap(event, p);
    d.stroke.push({x: p.x, y: p.y});
    const path = this.#path();
    this.#drag = null;
    this.#draw();
    if ( !path ) return ui.notifications.warn("KPE.Warn.ShapeTooSmall", {localize: true});
    if ( this.#options.preset ) await Walls.build({preset: this.#options.preset}, [path]);
  }

  static #cancel() {
    this.#drag = null;
    this.#points = null;
    this.#hover = null;
    hub()?.guide?.refresh();
    // (The canvas may have been redrawn, taking the graphics with it)
    if ( this.#graphics && !this.#graphics.destroyed ) this.#graphics.clear();
  }
}
