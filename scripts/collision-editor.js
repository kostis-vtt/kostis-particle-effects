// The collision editor: a particle's collision lines drawn over its preview (the studio and the manager). Draw a line
// point by point (click; click its first point to close it into a ring; double-click or right-click to finish), drag a
// point or a whole line, double-click a line to add a point, right-click a point to remove it, right-click a line
// between its points to cut it there (a ring opens into an arc). Start from the particle's edge and cut away what
// shouldn't stop anything.

import {COLLISION_LIMITS, COLLISION_STOPS, addLine, cutSegment, edgeLine, insertPoint, moveLine, movePoint, nearestPoint,
  nearestSegment, normalizeCollision, outlineLine, removeLine, removePoint, setStops, toggleClosed} from "./collision.js";
import {normalizeOutline, outlinePoints, outlineShape} from "./outline.js";

const SVG = "http://www.w3.org/2000/svg";

/** How close (in the square's units: the preview is 2 wide) the pointer must be to grab a point, or a line. */
const POINT_REACH = 0.06;
const LINE_REACH = 0.05;

/** How far the pointer moves before a press becomes a drag. */
const DRAG_START = 0.02;

const el = (name, attrs={}) => {
  const e = document.createElementNS(SVG, name);
  for ( const [k, v] of Object.entries(attrs) ) e.setAttribute(k, String(v));
  return e;
};
const pts = list => list.map(p => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(" ");

export class CollisionEditor {
  /**
   * @param {HTMLElement} host    The preview box to draw over
   * @param {object} options
   * @param {() => (object|null)} options.get          The collision
   * @param {(collision: object|null, final: boolean) => void} options.set
   * @param {() => (object|null)} options.outline      The particle's outline (shown faintly, for reference)
   * @param {(line: number) => void} [options.select]  A line was picked
   * @param {() => void} [options.changed]             Drawing started or ended (the app's buttons follow)
   */
  constructor(host, {get, set, outline, select, changed, selected=-1}) {
    Object.assign(this, {host, get, set, outlineOf: outline, onSelect: select, onChanged: changed});
    this.selected = selected;
    /** The line being drawn: its points so far, and where the pointer is. */
    this.drawing = null;
    this.#gesture = null;
    this.svg = el("svg", {viewBox: "-1 -1 2 2", preserveAspectRatio: "none", class: "kpe-outline-editor kpe-collision-editor"});
    host.classList.add("kpe-molding");
    host.append(this.svg);
    for ( const [type, fn] of [["pointerdown", this.#onDown], ["pointermove", this.#onMove], ["pointerup", this.#onUp],
      ["pointercancel", this.#onCancel], ["dblclick", this.#onDouble], ["contextmenu", this.#onContext]] ) this.svg.addEventListener(type, fn);
    this.render();
  }

  #gesture;

  get collision() {
    return normalizeCollision(this.get());
  }

  destroy() {
    this.svg.remove();
    this.host.classList.remove("kpe-molding");
  }

  /** Draw a new line with the next clicks. */
  startDrawing() {
    this.drawing = {points: [], hover: null};
    this.render();
    this.onChanged?.();
  }

  /** Finish the line being drawn (closed into a ring, or open); too short a line is dropped. */
  finishDrawing(closed=false) {
    const d = this.drawing;
    this.drawing = null;
    if ( d ) {
      // (The clicks of a double-click land on the same spot: one point)
      const points = d.points.filter((p, i) => (i === 0) || (Math.hypot(p.x - d.points[i - 1].x, p.y - d.points[i - 1].y) > 0.02));
      if ( points.length >= 2 ) {
        const next = addLine(this.collision, points, {closed: closed && (points.length >= 3)});
        this.selected = (next?.lines.length ?? 0) - 1;
        this.set(next, true);
      }
    }
    this.render();
    this.onChanged?.();
  }

  #local(event) {
    const r = this.svg.getBoundingClientRect();
    return {x: (((event.clientX - r.left) / Math.max(1, r.width)) * 2) - 1, y: (((event.clientY - r.top) / Math.max(1, r.height)) * 2) - 1};
  }

  render() {
    this.svg.replaceChildren();
    this.svg.classList.toggle("kpe-drawing", !!this.drawing);
    const outline = normalizeOutline(this.outlineOf?.()) ?? outlineShape("circle");
    this.svg.append(el("polygon", {class: "kpe-col-outline", points: pts(outlinePoints(outline, 8))}));
    this.svg.append(el("path", {class: "kpe-ol-pivot", d: "M-0.07,0L0.07,0M0,-0.07L0,0.07"}));
    const c = this.#gesture?.collision ?? this.collision;
    (c?.lines ?? []).forEach((l, li) => {
      const cls = `kpe-col-line stops-${l.stops}${li === this.selected ? " selected" : ""}`;
      this.svg.append(el(l.closed ? "polygon" : "polyline", {class: cls, points: pts(l.points)}));
      l.points.forEach(p => this.svg.append(el("rect", {class: "kpe-col-node", x: p.x - 0.03, y: p.y - 0.03, width: 0.06, height: 0.06})));
    });
    const d = this.drawing;
    if ( d?.points.length ) {
      const list = d.hover ? [...d.points, d.hover] : d.points;
      this.svg.append(el("polyline", {class: "kpe-col-draft", points: pts(list)}));
      // Its first point: click it to close the line into a ring
      const f = d.points[0];
      this.svg.append(el("circle", {class: "kpe-col-start", cx: f.x, cy: f.y, r: 0.04}));
    }
  }

  #emit(collision, final) {
    this.set(normalizeCollision(collision), final);
  }

  #hit(c, p) {
    const n = nearestPoint(c, p);
    if ( n.distance <= POINT_REACH ) return {kind: "point", line: n.line, point: n.point};
    const s = nearestSegment(c, p);
    if ( s.distance <= LINE_REACH ) return {kind: "line", line: s.line, segment: s.segment, x: s.x, y: s.y};
    return null;
  }

  #onDown = event => {
    if ( event.button !== 0 ) return;
    const p = this.#local(event);
    event.preventDefault();
    if ( this.drawing ) {
      const d = this.drawing;
      const f = d.points[0];
      if ( f && (d.points.length >= 3) && (Math.hypot(p.x - f.x, p.y - f.y) <= POINT_REACH) ) return this.finishDrawing(true);
      if ( d.points.length < COLLISION_LIMITS.points ) d.points.push(p);
      return this.render();
    }
    const base = this.collision;
    const hit = this.#hit(base, p);
    if ( !hit ) {
      this.selected = -1;
      this.onSelect?.(-1);
      return this.render();
    }
    this.svg.setPointerCapture?.(event.pointerId);
    this.#gesture = {...hit, base, start: p, collision: base, dragging: false};
  };

  #onMove = event => {
    const p = this.#local(event);
    if ( this.drawing ) {
      this.drawing.hover = p;
      return this.render();
    }
    const g = this.#gesture;
    if ( !g ) return;
    if ( !g.dragging ) {
      if ( Math.hypot(p.x - g.start.x, p.y - g.start.y) < DRAG_START ) return;
      g.dragging = true;
    }
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    if ( g.kind === "point" ) {
      const q = g.base.lines[g.line].points[g.point];
      g.collision = movePoint(g.base, g.line, g.point, q.x + dx, q.y + dy);
    } else g.collision = moveLine(g.base, g.line, dx, dy);
    this.#emit(g.collision, false);
    this.render();
  };

  #onUp = event => {
    const g = this.#gesture;
    this.#gesture = null;
    this.svg.releasePointerCapture?.(event.pointerId);
    if ( !g ) return;
    if ( g.dragging ) this.#emit(g.collision, true);
    // A click picks the line
    this.selected = g.line;
    this.onSelect?.(g.line);
    this.render();
  };

  #onCancel = () => {
    const g = this.#gesture;
    this.#gesture = null;
    if ( g?.dragging ) this.set(g.base, true);
    this.render();
  };

  #onDouble = event => {
    event.preventDefault();
    if ( this.drawing ) return this.finishDrawing(false);
    const base = this.collision;
    const hit = this.#hit(base, this.#local(event));
    if ( hit?.kind !== "line" ) return;
    this.#emit(insertPoint(base, hit.line, hit.segment, hit.x, hit.y), true);
    this.render();
  };

  #onContext = event => {
    event.preventDefault();
    if ( this.drawing ) return this.finishDrawing(false);
    const base = this.collision;
    const hit = this.#hit(base, this.#local(event));
    if ( hit?.kind === "point" ) this.#emit(removePoint(base, hit.line, hit.point), true);
    else if ( hit?.kind === "line" ) this.#emit(cutSegment(base, hit.line, hit.segment), true);
    else return;
    this.selected = -1;
    this.render();
  };
}

/* -------------------------------------------- */
/*  In an app                                   */
/* -------------------------------------------- */

/** The collision buttons and the lines over an app's preview (the studio and the manager use one each). */
export class CollisionControls {
  /**
   * @param {object} options
   * @param {() => (object|null)} options.get       The collision being edited
   * @param {(collision: object|null, final: boolean) => void} options.set
   * @param {() => (object|null)} options.preset    The particle's look (for its outline and edge)
   * @param {() => void} [options.refresh]          Redraw the app's buttons (drawing started or ended)
   */
  constructor({get, set, preset, refresh}) {
    Object.assign(this, {get, set, preset, refresh});
  }

  /** The lines are shown over the preview (the manager's Collision tab: always). */
  active = false;

  selected = -1;

  /** @type {CollisionEditor|null} */
  editor = null;

  #drawNext = false;

  /** Put the lines over a preview element (after every render), or take them away (null). */
  attach(preview) {
    // (A redraw mid-line keeps the line being drawn)
    const drawing = this.editor?.drawing ?? null;
    this.editor?.destroy();
    this.editor = this.active && preview ? new CollisionEditor(preview, {
      get: this.get, set: this.set, outline: () => this.preset()?.outline ?? null, selected: this.selected,
      select: line => {
        this.selected = line;
        this.refresh?.();
      },
      changed: () => this.refresh?.()
    }) : null;
    // (Taken first: starting the line redraws the app's buttons, which attaches again)
    const drawNext = this.#drawNext;
    this.#drawNext = false;
    if ( this.editor && drawNext ) this.editor.startDrawing();
    else if ( this.editor && drawing ) {
      this.editor.drawing = drawing;
      this.editor.render();
    }
  }

  get drawing() {
    return !!this.editor?.drawing || this.#drawNext;
  }

  /** What the shared collision tools (templates/collision-tools.hbs) show. */
  context() {
    const c = normalizeCollision(this.get());
    return {
      active: this.active, drawing: this.drawing, canAdd: (c?.lines.length ?? 0) < COLLISION_LIMITS.lines,
      lines: (c?.lines ?? []).map((l, i) => ({
        i, n: i + 1, selected: i === this.selected, closed: l.closed, count: l.points.length,
        stops: Object.entries(COLLISION_STOPS).map(([value, label]) => ({value, label, selected: value === l.stops}))
      }))
    };
  }

  /**
   * One of the collision buttons (data-action colToggle, colDraw, colFinish, colEdge, colOutline, colClear, colClose,
   * colRemove; per line: data-line).
   * @returns {boolean} whether the app should render again
   */
  action(name, target) {
    const c = normalizeCollision(this.get());
    const li = Number(target?.dataset?.line);
    const preset = this.preset();
    switch ( name ) {
      case "colToggle":
        this.active = !this.active;
        return true;
      case "colDraw":
        // (The app redraws for the click: the new editor starts the line)
        this.active = true;
        this.#drawNext = true;
        return true;
      case "colFinish":
        this.editor?.finishDrawing(target?.dataset?.closed === "1");
        return true;
      case "colEdge":
      case "colOutline": {
        if ( !preset ) return false;
        const line = name === "colEdge" ? edgeLine(preset) : outlineLine(preset);
        if ( line ) this.set(addLine(c, line.points, {closed: true, stops: line.stops}), true);
        this.active = true;
        this.selected = (normalizeCollision(this.get())?.lines.length ?? 1) - 1;
        return true;
      }
      case "colClear":
        this.selected = -1;
        this.set(null, true);
        return true;
      case "colClose":
        this.set(toggleClosed(c, li), true);
        return true;
      case "colRemove":
        this.selected = -1;
        this.set(removeLine(c, li), true);
        return true;
    }
    return false;
  }

  /** A line's "stops" dropdown (name col.stops.<line>). */
  stops(li, value) {
    this.set(setStops(normalizeCollision(this.get()), li, value), true);
  }

  destroy() {
    this.editor?.destroy();
    this.editor = null;
  }
}
