// The Collision tool (Kostis's Flying Paths controls): draw a particle's collision lines right where it stands. Click a
// particle to pick it; click inside its square to start a line and keep clicking to add points (click the first point
// to close it into a ring, double-click or right-click to finish). Drag a point or a whole line, double-click a line to
// add a point, right-click a point to remove it, right-click a line between its points to cut it there. Every change
// is one Ctrl+Z step; the walls follow (the active GM makes them).

import {FLAG_PARTICLE, HUB_ID, MODULE_ID, NO_HISTORY} from "./const.js";
import {COLLISION_LIMITS, addLine, cutSegment, insertPoint, lineSegments, moveLine, movePoint, nearestPoint, nearestSegment,
  normalizeCollision, removePoint} from "./collision.js";
import {normalizePreset} from "./presets.js";
import {frameOf, toLocal, toWorld} from "./shape-frame.js";
import {remember, restore, snapshot} from "./undo.js";
import {selectedTokens} from "./selection.js";

const hub = () => game.modules.get(HUB_ID)?.api;

/** How close (screen pixels) the pointer must be to grab a point or a line. */
const REACH = 10;

const COLOURS = {move: 0xffb347, sight: 0x4dd2ff, all: 0xff4d6d};

/** A particle's collision lines (normalized), or null. */
export function collisionOf(doc) {
  const p = doc?.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset;
  return p ? normalizePreset(p).collision : null;
}

/** Give particles collision lines (for everyone, one undo step). */
export async function saveCollision(docs, collision, {label}={}) {
  docs = docs.filter(d => d?.getFlag(MODULE_ID, FLAG_PARTICLE));
  const scene = docs[0]?.parent;
  if ( !scene ) return;
  collision = normalizeCollision(collision);
  const before = snapshot(docs);
  await scene.updateEmbeddedDocuments("Token", docs.map(d => ({_id: d.id, [`flags.${MODULE_ID}.${FLAG_PARTICLE}.preset.collision`]: collision})),
    {[NO_HISTORY]: true});
  remember(label ?? game.i18n.format("KPE.Undo.Collision", {count: docs.length}), () => restore(scene, before), scene);
}

export class CollisionTool {
  /** The particle whose lines are drawn (token id). */
  static #target = null;

  /** A gesture under way: {mode: "point"|"line", line, point, base, start, collision, dragging}. */
  static #drag = null;

  /** A line being drawn: {points (in its square), hover}. */
  static #drawing = null;

  /** Lines shown while their save is on its way (the token's own until it lands). */
  static #pending = null;

  static #graphics = null;

  static #hooks = [];

  static #active = false;

  static #hinted = false;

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
      dragCancel: () => this.#endDrag()
    };
  }

  /** The particle whose lines are drawn, if it is still there and yours to change. */
  static get target() {
    const doc = this.#target ? canvas.scene?.tokens.get(this.#target) : null;
    return doc?.getFlag(MODULE_ID, FLAG_PARTICLE) && doc.isOwner ? doc : null;
  }

  static select(token) {
    const id = typeof token === "string" ? token : (token?.document?.id ?? token?.id ?? null);
    if ( id !== this.#target ) {
      this.#drawing = null;
      this.#drag = null;
      this.#pending = null;
    }
    this.#target = id;
    this.#draw();
  }

  static #collision(doc) {
    return this.#drag?.collision ?? this.#pending ?? collisionOf(doc);
  }

  /** Map distance for REACH screen pixels, in the particle's own units. */
  static #reach(f) {
    return REACH / ((canvas.stage.scale.x || 1) * Math.max(1, Math.min(Math.abs(f.hx), Math.abs(f.hy))));
  }

  static #hit(doc, p) {
    const f = frameOf(doc);
    const q = toLocal(f, p);
    const reach = this.#reach(f);
    const c = this.#collision(doc);
    const n = nearestPoint(c, q);
    if ( n.distance <= reach ) return {kind: "point", line: n.line, point: n.point, q, c};
    const s = nearestSegment(c, q);
    if ( s.distance <= reach ) return {kind: "line", line: s.line, segment: s.segment, x: s.x, y: s.y, q, c};
    return {kind: Math.max(Math.abs(q.x), Math.abs(q.y)) <= 1 ? "inside" : null, q, c};
  }

  /** The topmost particle under a point that you may change (the smallest, when they overlap). */
  static #particleAt(p) {
    const hits = (canvas.tokens?.placeables ?? []).filter(t => t.visible && !t.isPreview && t.document.getFlag(MODULE_ID, FLAG_PARTICLE)
      && t.document.isOwner && t.bounds?.contains(p.x, p.y));
    hits.sort((a, b) => (a.w * a.h) - (b.w * b.h));
    return hits[0] ?? null;
  }

  /* -------------------------------------------- */
  /*  Drawing the lines                           */
  /* -------------------------------------------- */

  static #layer() {
    const overlay = hub()?.layer?.overlay(`${MODULE_ID}.collisionTool`);
    if ( !overlay ) return null;
    if ( !this.#graphics || this.#graphics.destroyed || (this.#graphics.parent !== overlay) ) this.#graphics = overlay.addChild(new PIXI.Graphics());
    return this.#graphics;
  }

  static #clear() {
    if ( this.#graphics && !this.#graphics.destroyed ) this.#graphics.clear();
  }

  static #draw() {
    if ( !this.#active ) return this.#clear();
    const g = this.#layer();
    if ( !g ) return;
    g.clear();
    const doc = this.target;
    if ( !doc?.object ) return;
    const f = frameOf(doc);
    const s = 1 / (canvas.stage.scale.x || 1);
    // Its square, faintly
    const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => toWorld(f, {x, y}));
    g.lineStyle(s, 0xffffff, 0.3);
    g.moveTo(box[0].x, box[0].y);
    for ( const b of box.slice(1) ) g.lineTo(b.x, b.y);
    g.lineTo(box[0].x, box[0].y);
    for ( const line of this.#collision(doc)?.lines ?? [] ) {
      for ( const [width, colour, alpha] of [[7, 0x000000, 0.4], [4, COLOURS[line.stops], 1]] ) {
        g.lineStyle(width * s, colour, alpha);
        for ( const [a, b] of lineSegments(line) ) {
          const p = toWorld(f, a);
          const q = toWorld(f, b);
          g.moveTo(p.x, p.y);
          g.lineTo(q.x, q.y);
        }
      }
      g.lineStyle(1.5 * s, 0xffffff, 1);
      for ( const pt of line.points ) {
        const w = toWorld(f, pt);
        g.beginFill(0x1b1b22, 1);
        g.drawRect(w.x - (5 * s), w.y - (5 * s), 10 * s, 10 * s);
        g.endFill();
      }
    }
    // The line being drawn, to the pointer
    const d = this.#drawing;
    if ( d?.points.length ) {
      const list = [...d.points, ...(d.hover ? [d.hover] : [])].map(p => toWorld(f, p));
      g.lineStyle(3 * s, 0xffe27a, 1);
      g.moveTo(list[0].x, list[0].y);
      for ( const w of list.slice(1) ) g.lineTo(w.x, w.y);
      g.lineStyle(1.5 * s, 0xffe27a, 1);
      g.beginFill(0xffe27a, 0.35);
      g.drawCircle(list[0].x, list[0].y, 7 * s);
      g.endFill();
    }
  }

  /* -------------------------------------------- */
  /*  Tool lifecycle                              */
  /* -------------------------------------------- */

  /** The pointer, while a line is drawn (the hub layer passes on clicks and drags, not plain moves). */
  static #onPointerMove = event => {
    if ( !this.#drawing || !canvas.ready ) return;
    const p = canvas.canvasCoordinatesFromClient?.({x: event.clientX, y: event.clientY});
    if ( p ) this.pointerMove(p);
  };

  static #activate() {
    this.#active = true;
    canvas.app?.view?.addEventListener?.("pointermove", this.#onPointerMove);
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
    if ( !this.#hinted ) ui.notifications.info("KPE.Info.CollisionTool", {localize: true});
    this.#hinted = true;
    this.#draw();
  }

  static #deactivate() {
    this.#active = false;
    canvas.app?.view?.removeEventListener?.("pointermove", this.#onPointerMove);
    for ( const [name, id] of this.#hooks ) Hooks.off(name, id);
    this.#hooks = [];
    this.#drawing = null;
    this.#drag = null;
    this.#clear();
  }

  /* -------------------------------------------- */
  /*  Input                                       */
  /* -------------------------------------------- */

  static #click(_event, p) {
    const doc = this.target;
    // Drawing a line: each click adds a point; its first point closes it
    if ( doc && this.#drawing ) {
      const d = this.#drawing;
      const f = frameOf(doc);
      const q = toLocal(f, p);
      const first = d.points[0];
      if ( first && (d.points.length >= 3) && (Math.hypot(q.x - first.x, q.y - first.y) <= this.#reach(f)) ) return this.#finish(true);
      if ( d.points.length < COLLISION_LIMITS.points ) d.points.push({x: Math.max(-1, Math.min(1, q.x)), y: Math.max(-1, Math.min(1, q.y))});
      return this.#draw();
    }
    const hit = doc ? this.#hit(doc, p) : null;
    if ( hit?.kind === "point" || hit?.kind === "line" ) return;
    // Another particle is picked; inside this one's square a new line starts
    const t = this.#particleAt(p);
    if ( t && (t.document.id !== doc?.id) ) return this.select(t.document);
    if ( doc && (hit?.kind === "inside") ) {
      if ( (this.#collision(doc)?.lines.length ?? 0) >= COLLISION_LIMITS.lines ) return;
      this.#drawing = {points: [hit.q], hover: null};
      return this.#draw();
    }
    this.select(t?.document ?? null);
  }

  static #doubleClick(_event, p) {
    const doc = this.target;
    if ( !doc ) return;
    if ( this.#drawing ) return this.#finish(false);
    const hit = this.#hit(doc, p);
    if ( hit.kind === "line" ) return this.#save(doc, insertPoint(hit.c, hit.line, hit.segment, hit.x, hit.y));
  }

  static #rightClick(_event, p) {
    const doc = this.target;
    if ( !doc ) return;
    if ( this.#drawing ) return this.#finish(false);
    const hit = this.#hit(doc, p);
    if ( hit.kind === "point" ) return this.#save(doc, removePoint(hit.c, hit.line, hit.point));
    if ( hit.kind === "line" ) return this.#save(doc, cutSegment(hit.c, hit.line, hit.segment));
  }

  static #dragStart(_event, p) {
    const doc = this.target;
    if ( !doc || this.#drawing ) return;
    const hit = this.#hit(doc, p);
    if ( (hit.kind !== "point") && (hit.kind !== "line") ) return;
    this.#drag = {...hit, base: hit.c, start: hit.q, collision: hit.c};
  }

  static #dragMove(_event, p) {
    const g = this.#drag;
    const doc = this.target;
    if ( !g || !doc ) return;
    const q = toLocal(frameOf(doc), p);
    const dx = q.x - g.start.x;
    const dy = q.y - g.start.y;
    if ( g.kind === "point" ) {
      const o = g.base.lines[g.line].points[g.point];
      g.collision = movePoint(g.base, g.line, g.point, o.x + dx, o.y + dy);
    } else g.collision = moveLine(g.base, g.line, dx, dy);
    this.#draw();
  }

  static #dragDrop() {
    const g = this.#drag;
    this.#drag = null;
    const doc = this.target;
    if ( !g || !doc ) return this.#draw();
    return this.#save(doc, g.collision);
  }

  static #endDrag() {
    this.#drag = null;
    this.#draw();
  }

  /** Finish the line being drawn (closed into a ring, or open). */
  static #finish(closed) {
    const doc = this.target;
    const d = this.#drawing;
    this.#drawing = null;
    if ( !doc || !d ) return this.#draw();
    // (The clicks of a double-click land on the same spot: one point)
    const points = d.points.filter((q, i) => (i === 0) || (Math.hypot(q.x - d.points[i - 1].x, q.y - d.points[i - 1].y) > 0.02));
    if ( points.length < 2 ) return this.#draw();
    return this.#save(doc, addLine(this.#collision(doc), points, {closed: closed && (points.length >= 3)}));
  }

  static async #save(doc, collision) {
    this.#pending = normalizeCollision(collision);
    this.#draw();
    try {
      await saveCollision([doc], collision);
    } finally {
      this.#pending = null;
      this.#draw();
    }
  }

  /** While drawing, the line follows the pointer. */
  static pointerMove(p) {
    const doc = this.target;
    if ( !this.#drawing || !doc ) return;
    this.#drawing.hover = toLocal(frameOf(doc), p);
    this.#draw();
  }
}
