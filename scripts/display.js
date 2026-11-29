// How particle tokens show on the map: behind the other tokens unless they are set to be in front; seen whenever any
// part of their shape is in view (Foundry asks about a token's middle, so a big effect whose middle stands behind a
// wall would vanish); or seen always, drawn above the walls' shadows and the fog of war (in the tokens' layer, under
// the tokens or over them). Obstacles move freely through their own walls.

import {FLAG_PARTICLE, MODULE_ID, TOKENS_LAYER} from "./const.js";
import {shapeSamplePoints} from "./shape-frame.js";

/** Foundry's sort layer for tokens; particles behind them sit just under it (still above tiles and drawings). */
export const BELOW_TOKENS = TOKENS_LAYER - 5;

/** A token's stored particle preset (raw), or null. */
const rawPreset = doc => doc?.getFlag?.(MODULE_ID, FLAG_PARTICLE)?.preset ?? null;

/** Is this token a particle that players see always? */
export function seenAlways(doc) {
  return rawPreset(doc)?.token?.seen === "always";
}

/** Does this particle have collision lines (walls of its own, which it moves through)? */
export function isObstacle(doc) {
  return !!rawPreset(doc)?.collision?.lines?.length;
}

export class ParticleDisplay {
  /** The copies of always-seen particles, drawn in the tokens' layer (above the fog). */
  static #overlays = new WeakMap();

  /** Where they are drawn: under the tokens' objects ("back"), or over them ("front"). */
  static #containers = {};

  /** Bring a token's drawing in line with its particle settings (after every refresh of the token). */
  static refresh(token) {
    const mesh = token?.mesh;
    if ( !mesh || token.destroyed ) return;
    const raw = rawPreset(token.document);
    if ( !raw ) {
      if ( this.#overlays.has(token) ) this.#dropOverlay(token);
      return;
    }
    // Behind the other tokens (Foundry puts every token's mesh on the tokens' layer as it refreshes)
    if ( raw.token?.layer !== "above" ) mesh.sortLayer = BELOW_TOKENS;
    if ( (raw.token?.seen === "always") && !token.isPreview ) this.#overlay(token);
    else if ( this.#overlays.has(token) ) this.#dropOverlay(token);
  }

  /** A container in the tokens' layer (which is above the fog): under the tokens, or over them. */
  static #container(front) {
    const layer = canvas?.tokens;
    if ( !layer?.addChild ) return null;
    const key = front ? "front" : "back";
    let c = this.#containers[key];
    if ( !c || c.destroyed || (c.parent !== layer) ) {
      c = new PIXI.Container();
      c.eventMode = "none";
      c.zIndex = front ? 1000 : -1000;
      if ( front || !layer.addChildAt ) layer.addChild(c);
      else layer.addChildAt(c, 0);
      this.#containers[key] = c;
    }
    return c;
  }

  /** Draw the particle in the tokens' layer instead of with the map. */
  static #overlay(token) {
    const mesh = token.mesh;
    const container = this.#container(token.document.getFlag(MODULE_ID, FLAG_PARTICLE)?.preset?.token?.layer === "above");
    if ( !container ) return;
    let sprite = this.#overlays.get(token);
    if ( !sprite || sprite.destroyed || (sprite.parent !== container) ) {
      if ( sprite && !sprite.destroyed ) sprite.destroy();
      sprite = new PIXI.Sprite();
      sprite.eventMode = "none";
      container.addChild(sprite);
      this.#overlays.set(token, sprite);
    }
    // Where the mesh would be (the mesh is in world coordinates, like the layer)
    sprite.texture = mesh.texture;
    sprite.anchor?.set(mesh.anchor?.x ?? 0.5, mesh.anchor?.y ?? 0.5);
    sprite.position.set(mesh.position?.x ?? 0, mesh.position?.y ?? 0);
    sprite.rotation = mesh.rotation ?? 0;
    sprite.scale.set(mesh.scale?.x ?? 1, mesh.scale?.y ?? 1);
    // Faded while dragged, and for the GM while hidden from players
    sprite.alpha = (mesh.alpha ?? 1) * (token.document.hidden ? 0.5 : 1);
    sprite.visible = (token.visible !== false) && (token.renderable !== false);
    mesh.renderable = false;
  }

  /** A token object is going away: its copy goes too. */
  /** A token object is going away: its overlay goes with it. */
  static forget(token) {
    const sprite = this.#overlays.get(token);
    this.#overlays.delete(token);
    if ( sprite && !sprite.destroyed ) sprite.destroy();
  }

  /** The token is no longer seen always: its overlay goes, and its own picture shows again. */
  static #dropOverlay(token) {
    this.forget(token);
    if ( token.mesh ) token.mesh.renderable = true;
  }

  /** Is a particle drawn above the fog? (For tests and the manager.) */
  static overlayOf(token) {
    return this.#overlays.get(token) ?? null;
  }

  /* -------------------------------------------- */
  /*  Foundry's own checks                        */
  /* -------------------------------------------- */

  /** Teach Foundry's tokens about particles (once, at setup). */
  static patch() {
    const Token = foundry.canvas.placeables.Token;
    const TokenDocument = foundry.documents?.TokenDocument;

    // Seen always: visible to everyone, wherever the viewers are (still hidden from players if the GM hid it)
    wrap("foundry.canvas.placeables.Token.prototype.isVisible", Token.prototype, "isVisible", function(wrapped) {
      if ( this.isPreview || !seenAlways(this.document) ) return wrapped();
      // (While its settings are open, Foundry shows a copy instead)
      if ( this._preview?._previewType === "config" ) return false;
      this.detectionFilter = null;
      if ( this.document.hidden && !game.user.isGM ) return false;
      // (As Foundry has it for any token: one you control is always shown to you)
      if ( this.controlled ) return true;
      if ( this.isFilteredOut ) return false;
      return !this._testCulled?.();
    }, {getter: true});

    // Seen when any part of it is in view: Foundry tests these points
    if ( TokenDocument?.prototype?.getVisibilityTestPoints ) {
      wrap("foundry.documents.TokenDocument.prototype.getVisibilityTestPoints", TokenDocument.prototype, "getVisibilityTestPoints",
        function(wrapped, data={}) {
          const raw = rawPreset(this);
          // (Small plain particles: Foundry's own point is enough. Asked every frame a vision source moves, so the
          // rest skip Foundry's points, which it works out with a sight test of their own, and use the shape's)
          if ( !raw || (!raw.outline && (Math.max(data.width ?? this.width, data.height ?? this.height) < 1)) ) return wrapped(data);
          try {
            const elevation = this.getMovementOrigin?.(data)?.elevation ?? data.elevation ?? this.elevation ?? 0;
            return shapeSamplePoints(this, {data}).map(p => ({x: p.x, y: p.y, elevation}));
          } catch(err) {
            return wrapped(data);
          }
        });
    }

    // An obstacle isn't stopped by its own walls (nor any others: it is an effect, not a creature)
    if ( Token.prototype.constrainMovementPath ) {
      wrap("foundry.canvas.placeables.Token.prototype.constrainMovementPath", Token.prototype, "constrainMovementPath",
        function(wrapped, waypoints, options={}) {
          return wrapped(waypoints, isObstacle(this.document) ? {...options, ignoreWalls: true} : options);
        });
    }
  }
}

/** Wrap a method or getter with libWrapper when it is there, else by hand. */
function wrap(path, owner, name, fn, {getter=false}={}) {
  if ( globalThis.libWrapper && game.modules.get("lib-wrapper")?.active ) {
    libWrapper.register(MODULE_ID, path, fn, "MIXED");
    return;
  }
  if ( getter ) {
    const desc = Object.getOwnPropertyDescriptor(owner, name);
    if ( !desc?.get ) return;
    Object.defineProperty(owner, name, {...desc, get() {
      return fn.call(this, () => desc.get.call(this));
    }});
    return;
  }
  const original = owner[name];
  if ( typeof original !== "function" ) return;
  owner[name] = function(...args) {
    return fn.call(this, (...a) => original.apply(this, a), ...args);
  };
}
