// The Mold tool (Kostis's Flying Paths controls): shape a placed particle by hand, right where it stands. Click a
// particle to pick it, then drag its points, drag an edge to pull out a new corner, or drag inside to move the whole
// outline; double-click a point to make it sharp or round, double-click an edge to add a point, right-click a point to
// remove it. The cross is the particle's centre: drag it anywhere (the shape stays where it is), double-click it to
// centre the particle on its shape. Every change is one Ctrl+Z step.

import {FLAG_PARTICLE, HUB_ID, MODULE_ID, NO_HISTORY} from "./const.js";
import {OUTLINE_NODES, insertNode, moveNode, moveOutline, nearestNode, nearestOnOutline, normalizeOutline, outlineKey,
  outlinePoints, outlineShape, removeNode, toggleCorner} from "./outline.js";
import {normalizePreset} from "./presets.js";
import {ParticleTokens} from "./tokens.js";
import {bake} from "./textures.js";
import {PLACE, remember, restore, snapshot} from "./undo.js";
import {selectedTokens} from "./selection.js";
import {centreUpdate, frameOf, pivotUpdate, toLocal, toWorld} from "./shape-frame.js";
import {drawSnapMark, snapOption, snapPoint} from "./snap.js";
import {setSmooth} from "./outline.js";
import {FLAG_OBSTACLE} from "./obstacles.js";

const hub = () => game.modules.get(HUB_ID)?.api;

/** How close (screen pixels) the pointer must be to grab a point or an edge. */
const REACH = 10;

export class MoldTool {
  /** The particle being shaped (token id). */
  static #target = null;

  /** The outline while a gesture is under way: {mode, index, near, base, initial, start, outline}. */
  static #drag = null;

  static #graphics = null;

  static #hooks = [];

  /** Changes are saved one after another, in order. */
  static #queue = Promise.resolve();

  /**
   * Outlines being saved (token id → {outline, square}): the points stay where they were left meanwhile. `square` is
   * the token's new place and size when its centre moves (the points are drawn there until it lands).
   */
  static #pending = new Map();

  static #hinted = false;

  /** The tool is in use (a save finishing later must not draw points on the map). */
  static #active = false;

  /** Where the dragged point snapped to (shown as a ring). */
  static #snapped = null;

  /** The tool's guide: what each click does, and buttons for everything. */
  static help() {
    const doc = this.target;
    return {
      title: "Mold", icon: "fa-solid fa-hand",
      intro: "Shape a particle by hand right where it stands, and move its centre (the blue cross).",
      status: doc ? `Shaping “${doc.name}”` : "Click a particle to pick it",
      lines: [
        {how: "Click a particle", what: "picks it (its outline's points and its centre show)"},
        {how: "Drag a point", what: "moves it"},
        {how: "Drag an edge", what: "pulls a new corner out of it"},
        {how: "Drag inside", what: "moves the whole outline"},
        {how: "Double-click a point", what: "makes it a sharp corner, or round again"},
        {how: "Double-click an edge", what: "adds a point there"},
        {how: "Right-click a point", what: "removes it"},
        {how: "Drag the cross", what: "moves the particle's centre (the shape stays where it is)"},
        {how: "Double-click the cross", what: "puts the centre in the middle of the shape"},
        {how: "Undo", what: "every change is one step (Ctrl+Z, or the History button)"}
      ],
      actions: [
        {label: "Centre on its shape", icon: "fa-solid fa-crosshairs", disabled: !doc, run: () => this.centre(),
          hint: "Put the token's centre in the middle of its shape and fit the token round it"},
        {label: "All corners", icon: "fa-solid fa-draw-polygon", disabled: !doc, run: () => this.smooth(0), hint: "Make every point a sharp corner"},
        {label: "All curves", icon: "fa-solid fa-bezier-curve", disabled: !doc, run: () => this.smooth(1), hint: "Make every point round"},
        {label: "More settings", icon: "fa-solid fa-list-check", disabled: !doc, hint: "Its Shape tab in Scene particles (draw it over a big preview, start from a shape)",
          run: () => game.modules.get(MODULE_ID).api.openManager({tokens: [doc.id], tab: "shape"})}
      ],
      options: [snapOption()]
    };
  }

  /** Centre the picked particle on its shape (the guide's button). */
  static centre() {
    const doc = this.target;
    if ( doc ) return this.#recentre(doc);
  }

  /** Make every point of the picked particle's outline sharp (0) or round (1). */
  static smooth(value) {
    const doc = this.target;
    if ( doc ) return this.#save(doc, setSmooth(this.#outlineOf(doc), value), "Mold");
  }

  /** Snap a point being dragged (not to the particle's own collision walls). */
  static #snap(event, p, doc) {
    const s = snapPoint(p, {event, skip: w => w.getFlag(MODULE_ID, FLAG_OBSTACLE)?.token === doc.id});
    this.#snapped = s.snapped ? s : null;
    return s;
  }

  /** The tool's canvas handlers (registered with the hub in tools.js). */
  static get handlers() {
    return {
      activate: () => this.#activate(),
      deactivate: () => this.#deactivate(),
      click: (event, p) => this.#click(event, p),
      doubleClick: (event, p) => this.#doubleClick(event, p),
      rightClick: (event, p) => this.#rightClick(event, p),
      dragStart: (event, p) => this.#dragStart(event, p),
      dragMove: (event, p) => this.#dragMove(event, p),
      dragDrop: (event, p) => this.#dragDrop(event, p),
      dragCancel: event => this.#dragCancel(event)
    };
  }

  /** The particle being shaped, if it is still there and yours to change. */
  static get target() {
    const doc = this.#target ? canvas.scene?.tokens.get(this.#target) : null;
    return doc?.getFlag(MODULE_ID, FLAG_PARTICLE) && doc.isOwner ? doc : null;
  }

  /** Shape this particle (a token, its document or its id; null to stop). */
  static select(token) {
    const id = typeof token === "string" ? token : (token?.document?.id ?? token?.id ?? null);
    if ( id !== this.#target ) this.#endDrag();
    this.#target = id;
    this.#draw();
    hub()?.guide?.refresh();
  }

  /* -------------------------------------------- */
  /*  Geometry                                    */
  /* -------------------------------------------- */

  /** The particle's image square on the map: centre, half sizes (negative when mirrored) and turn. */
  static #frame(doc) {
    return doc.object ? frameOf(doc, this.#pending.get(doc.id)?.square ?? {}) : null;
  }

  static #toWorld(f, p) {
    return toWorld(f, p);
  }

  static #toLocal(f, w) {
    return toLocal(f, w);
  }

  /** The outline shown for a particle (being saved, its own, or the circle it is molded from). */
  static #outlineOf(doc) {
    if ( this.#pending.has(doc.id) ) return this.#pending.get(doc.id).outline;
    return normalizeOutline(doc.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset?.outline) ?? outlineShape("circle");
  }

  /** Map distance for REACH screen pixels, in the particle's own units. */
  static #reach(f) {
    return REACH / (canvas.stage.scale.x * Math.max(1, Math.min(Math.abs(f.hx), Math.abs(f.hy))));
  }

  /** What is under a point: {kind: "pivot"} | {kind: "node", index} | {kind: "edge", near} | {kind: "inside"} | null. */
  static #hit(doc, p) {
    const f = this.#frame(doc);
    if ( !f ) return null;
    const o = this.#drag?.outline ?? this.#outlineOf(doc);
    const q = this.#toLocal(f, p);
    const reach = this.#reach(f);
    // The centre comes first (it may sit right on a point or an edge)
    if ( Math.hypot(p.x - f.c.x, p.y - f.c.y) <= REACH / (canvas.stage.scale.x || 1) ) return {kind: "pivot", q, o};
    const node = nearestNode(o, q);
    if ( node.distance <= reach ) return {kind: "node", index: node.index, q, o};
    const near = nearestOnOutline(o, q);
    if ( near.distance <= reach ) return {kind: "edge", near, q, o};
    const pts = outlinePoints(o, 12);
    let inside = false;
    for ( let i = 0, j = pts.length - 1; i < pts.length; j = i++ ) {
      const a = pts[i];
      const b = pts[j];
      if ( ((a.y > q.y) !== (b.y > q.y)) && (q.x < (((b.x - a.x) * (q.y - a.y)) / (b.y - a.y)) + a.x) ) inside = !inside;
    }
    return inside ? {kind: "inside", q, o} : null;
  }

  /** The topmost particle under a point that you may change (the smallest, when they overlap). */
  static #particleAt(p) {
    const hits = (canvas.tokens?.placeables ?? []).filter(t => t.visible && !t.isPreview && t.document.getFlag(MODULE_ID, FLAG_PARTICLE)
      && t.document.isOwner && t.bounds?.contains(p.x, p.y));
    hits.sort((a, b) => (a.w * a.h) - (b.w * b.h));
    return hits[0] ?? null;
  }

  /* -------------------------------------------- */
  /*  Drawing the points                          */
  /* -------------------------------------------- */

  static #graphicsLayer() {
    const overlay = hub()?.layer?.overlay(`${MODULE_ID}.mold`);
    if ( !overlay ) return null;
    if ( !this.#graphics || this.#graphics.destroyed || (this.#graphics.parent !== overlay) ) {
      this.#graphics = overlay.addChild(new PIXI.Graphics());
    }
    return this.#graphics;
  }

  static #draw() {
    if ( !this.#active ) {
      this.#clearGraphics();
      return;
    }
    const g = this.#graphicsLayer();
    if ( !g ) return;
    g.clear();
    const doc = this.target;
    const f = doc ? this.#frame(doc) : null;
    if ( !f ) return;
    const s = 1 / (canvas.stage.scale.x || 1);
    const o = this.#drag?.outline ?? this.#outlineOf(doc);
    // The particle's square, faintly
    const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => this.#toWorld(f, {x, y}));
    g.lineStyle(s, 0xffffff, 0.3);
    g.moveTo(box[0].x, box[0].y);
    for ( const b of box.slice(1) ) g.lineTo(b.x, b.y);
    g.closePath();
    // The outline
    const pts = outlinePoints(o, 16).map(p => this.#toWorld(f, p));
    g.lineStyle(4 * s, 0x000000, 0.35);
    g.moveTo(pts[0].x, pts[0].y);
    for ( const p of pts.slice(1) ) g.lineTo(p.x, p.y);
    g.closePath();
    g.lineStyle(2 * s, 0xffffff, 0.95);
    g.moveTo(pts[0].x, pts[0].y);
    for ( const p of pts.slice(1) ) g.lineTo(p.x, p.y);
    g.closePath();
    // The centre: a cross (where it is being dragged to, while it is)
    const c = this.#drag?.mode === "pivot" ? this.#drag.to : f.c;
    for ( const [width, color, alpha] of [[4, 0x000000, 0.4], [2, 0x4dd2ff, 1]] ) {
      g.lineStyle(width * s, color, alpha);
      g.moveTo(c.x - (9 * s), c.y);
      g.lineTo(c.x + (9 * s), c.y);
      g.moveTo(c.x, c.y - (9 * s));
      g.lineTo(c.x, c.y + (9 * s));
      g.drawCircle(c.x, c.y, 4 * s);
    }
    if ( this.#drag?.dragging ) drawSnapMark(g, this.#snapped);
    // The points: round ones as circles, corners as squares
    for ( const n of o.nodes ) {
      const w = this.#toWorld(f, n);
      g.lineStyle(1.5 * s, 0xffffff, 1);
      if ( n.smooth > 0.5 ) {
        g.beginFill(0xb46cff, 1);
        g.drawCircle(w.x, w.y, 6 * s);
      } else {
        g.beginFill(0xffb347, 1);
        g.drawRect(w.x - (5.5 * s), w.y - (5.5 * s), 11 * s, 11 * s);
      }
      g.endFill();
    }
  }

  /* -------------------------------------------- */
  /*  Tool lifecycle                              */
  /* -------------------------------------------- */

  static #activate() {
    this.#active = true;
    // Start on the selected particle, if there is one
    if ( !this.target ) {
      const picked = selectedTokens().find(t => t.document.getFlag(MODULE_ID, FLAG_PARTICLE) && t.document.isOwner);
      if ( picked ) this.#target = picked.id;
    }
    const redraw = () => this.#draw();
    this.#hooks = [
      ["refreshToken", Hooks.on("refreshToken", t => { if ( t.id === this.#target ) redraw(); })],
      ["updateToken", Hooks.on("updateToken", d => { if ( d.id === this.#target ) redraw(); })],
      ["deleteToken", Hooks.on("deleteToken", d => { if ( d.id === this.#target ) this.select(null); })],
      ["canvasPan", Hooks.on("canvasPan", redraw)]
    ];
    if ( !this.#hinted ) ui.notifications.info("KPE.Info.Mold", {localize: true});
    this.#hinted = true;
    this.#draw();
  }

  static #deactivate() {
    this.#active = false;
    for ( const [name, id] of this.#hooks ) Hooks.off(name, id);
    this.#hooks = [];
    this.#endDrag();
    this.#clearGraphics();
  }

  /** (The canvas may have been redrawn, taking the graphics with it.) */
  static #clearGraphics() {
    if ( this.#graphics && !this.#graphics.destroyed ) this.#graphics.clear();
  }

  /* -------------------------------------------- */
  /*  Input                                       */
  /* -------------------------------------------- */

  static #click(_event, p) {
    const doc = this.target;
    // Clicks on the particle being shaped are for its points (a double-click acts on them)
    if ( doc && this.#hit(doc, p) ) return;
    const t = this.#particleAt(p);
    this.select(t ? t.document : null);
  }

  static #doubleClick(_event, p) {
    const doc = this.target;
    const hit = doc ? this.#hit(doc, p) : null;
    if ( hit?.kind === "pivot" ) return this.#recentre(doc);
    if ( hit?.kind === "node" ) return this.#save(doc, toggleCorner(hit.o, hit.index), "MoldCorner");
    if ( hit?.kind === "edge" ) return this.#save(doc, insertNode(hit.o, hit.near.segment, hit.near.x, hit.near.y), "MoldPoint");
  }

  static #rightClick(_event, p) {
    const doc = this.target;
    const hit = doc ? this.#hit(doc, p) : null;
    if ( hit?.kind === "node" ) return this.#save(doc, removeNode(hit.o, hit.index), "MoldRemove");
  }

  static #dragStart(_event, p) {
    let doc = this.target;
    let hit = doc ? this.#hit(doc, p) : null;
    // A drag on another particle picks it and moves its outline
    if ( !hit ) {
      const t = this.#particleAt(p);
      if ( !t ) return;
      this.select(t.document);
      doc = t.document;
      hit = this.#hit(doc, p);
      if ( !hit ) return;
    }
    const base = hit.o;
    this.#drag = {id: doc.id, mode: hit.kind === "inside" ? "move" : hit.kind, index: hit.index, near: hit.near, base, initial: base,
      start: hit.q, outline: base, from: {x: p.x, y: p.y}, to: {x: p.x, y: p.y}};
  }

  static #dragMove(event, p) {
    const g = this.#drag;
    const doc = this.target;
    if ( !g || !doc || (doc.id !== g.id) ) return;
    const f = this.#frame(doc);
    if ( !f ) return;
    g.dragging = true;
    // The centre follows the pointer; the shape stays put until it is let go
    if ( g.mode === "pivot" ) {
      const s = this.#snap(event, p, doc);
      g.to = {x: s.x, y: s.y};
      g.snapTo = s.snapped ? {x: s.x, y: s.y} : null;
      return this.#draw();
    }
    // A point (or a new corner) snaps to wall ends and the grid
    if ( g.mode !== "move" ) {
      const s = this.#snap(event, p, doc);
      if ( s.snapped ) {
        const q = this.#toLocal(f, s);
        const n = (g.mode === "edge") ? {x: g.near.x, y: g.near.y} : g.base.nodes[g.index];
        p = this.#toWorld(f, {x: q.x - (n.x - g.start.x), y: q.y - (n.y - g.start.y)});
      }
    } else this.#snapped = null;
    const q = this.#toLocal(f, p);
    if ( g.mode === "edge" ) {
      // Pulling an edge makes a new corner there (unless the outline has all the points it may have)
      if ( g.base.nodes.length >= OUTLINE_NODES.max ) {
        this.#drag = null;
        return this.#draw();
      }
      g.base = insertNode(g.base, g.near.segment, g.near.x, g.near.y);
      g.mode = "node";
      g.index = g.near.segment + 1;
    }
    // A point moves with the pointer from where it was grabbed
    const dx = q.x - g.start.x;
    const dy = q.y - g.start.y;
    if ( g.mode === "node" ) {
      const n = g.base.nodes[g.index];
      g.outline = moveNode(g.base, g.index, n.x + dx, n.y + dy);
    } else g.outline = moveOutline(g.base, dx, dy);
    // Shown at once on this client; saved when the drag ends
    const data = doc.getFlag(MODULE_ID, FLAG_PARTICLE);
    ParticleTokens.previewLook([doc.id], {...data.preset, outline: g.outline});
    this.#draw();
  }

  static #dragDrop(_event, _p) {
    const g = this.#drag;
    this.#drag = null;
    const doc = this.target;
    if ( !g || !doc || (doc.id !== g.id) ) return this.#draw();
    this.#snapped = null;
    if ( g.mode === "pivot" ) {
      const f = this.#frame(doc);
      const moved = f && (Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y) > 1);
      // Snapped: exactly there; else by how far it was dragged (the press needn't have been on its exact middle)
      const to = g.snapTo ?? (f ? {x: f.c.x + (g.to.x - g.from.x), y: f.c.y + (g.to.y - g.from.y)} : null);
      return moved ? this.#movePivot(doc, to) : this.#draw();
    }
    if ( outlineKey(g.outline) === outlineKey(g.initial) ) {
      this.#settle(doc.id);
      return this.#draw();
    }
    return this.#save(doc, g.outline, g.mode === "move" ? "MoldMove" : "Mold");
  }

  static #dragCancel() {
    this.#endDrag();
    this.#draw();
  }

  static #endDrag() {
    const g = this.#drag;
    this.#drag = null;
    if ( g ) this.#settle(g.id);
  }

  /** Show a particle as it is, or with the shape it is being given while that is saved. */
  static #settle(id) {
    const mark = this.#pending.get(id);
    // (A shape whose token is about to move is shown once it has: in the old square it would be in the wrong place)
    const preset = mark && !mark.square ? canvas.scene?.tokens.get(id)?.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset : null;
    ParticleTokens.previewLook([id], preset ? {...preset, outline: mark.outline} : null);
  }

  /* -------------------------------------------- */
  /*  Saving                                      */
  /* -------------------------------------------- */

  /** Move the particle's centre to a point on the map, its shape staying where it is (one undo step). */
  static #movePivot(doc, point) {
    const data = doc.getFlag(MODULE_ID, FLAG_PARTICLE);
    if ( !data?.preset ) return;
    const u = pivotUpdate(doc, point, {preset: normalizePreset({...data.preset, outline: this.#outlineOf(doc)}),
      data: this.#pending.get(doc.id)?.square});
    return this.#save(doc, u.outline, "MoldCentre", u);
  }

  /** Centre the particle on its shape and fit its square round it. */
  static #recentre(doc) {
    const data = doc.getFlag(MODULE_ID, FLAG_PARTICLE);
    if ( !data?.preset ) return;
    const u = centreUpdate(doc, {preset: normalizePreset({...data.preset, outline: this.#outlineOf(doc)}),
      data: this.#pending.get(doc.id)?.square});
    if ( !u ) return ui.notifications.info("KPE.Info.Centred", {localize: true});
    return this.#save(doc, u.outline, "MoldCentre", u);
  }

  /**
   * Give a particle a new outline (for everyone): its image is made first, the change is one undo step.
   * @param {object} [square]   A new place and size for the token too ({x, y, width, height}: its centre moved)
   * @returns {Promise<void>}
   */
  static #save(doc, outline, label, square=null) {
    const scene = doc.parent;
    const id = doc.id;
    outline = normalizeOutline(outline);
    // (A later change waiting on this one starts from the square this one gives the token)
    const mark = {outline: outline ?? outlineShape("circle"), square: square ?? this.#pending.get(id)?.square ?? null};
    this.#pending.set(id, mark);
    this.#draw();
    const run = async () => {
      const current = scene.tokens.get(id);
      const data = current?.getFlag(MODULE_ID, FLAG_PARTICLE);
      if ( !data?.preset ) return;
      const preset = normalizePreset({...data.preset, outline});
      // Keep showing the new shape while its image is made (unless the token moves with it: then once it has)
      if ( !mark.square ) ParticleTokens.previewLook([id], preset);
      try {
        const src = await bake(preset);
        const place = square ? {x: square.x, y: square.y, width: square.width, height: square.height} : {};
        const before = snapshot([current], ["texture.src", ...Object.keys(place)]);
        await current.update({...place, "texture.src": src, flags: {[MODULE_ID]: {[FLAG_PARTICLE]: {preset, variant: data.variant ?? 0}}}},
          {[NO_HISTORY]: true, ...PLACE});
        remember(game.i18n.format(`KPE.Undo.${label}`, {name: current.name}), () => restore(scene, before), scene);
      } catch(err) {
        console.error(`${MODULE_ID} | mold`, err);
        ui.notifications.error("KPE.Error.Mold", {localize: true});
      } finally {
        // (A later change to the same particle may already be waiting: it keeps its own outline shown)
        if ( this.#pending.get(id) === mark ) this.#pending.delete(id);
        if ( (this.#drag?.id !== id) && !this.#pending.has(id) ) ParticleTokens.previewLook([id], null);
        this.#draw();
      }
    };
    this.#queue = this.#queue.then(run, run);
    return this.#queue;
  }
}
