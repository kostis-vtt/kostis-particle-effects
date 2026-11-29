// What you'll get, before you click: the particle under the pointer (at its real size, see-through) while the place
// or cast tools are in use, or a ring where an emitter would go.

import {HUB_ID, MODULE_ID} from "./const.js";
import {LiveTextures} from "./textures.js";
import {normalizePreset} from "./presets.js";

const USER = "kpe-ghost";
const overlay = () => game.modules.get(HUB_ID)?.api?.layer?.overlay(`${MODULE_ID}.ghost`) ?? null;

export class Ghost {
  static #sprite = null;

  static #key = null;

  static #ring = null;

  /** The look last shown, as given and as worked out (the pointer moves many times a second: same look, same work). */
  static #last = {given: null, size: null, grid: null, quality: null, preset: null, px: 0};

  /** Show a particle look at a point, `size` squares across. */
  static show(preset, p, {size}={}) {
    const o = overlay();
    if ( !o || !preset ) return this.hide();
    const grid = canvas.dimensions?.size ?? 100;
    const last = this.#last;
    const quality = LiveTextures.quality;
    // (The studio's unsaved look is changed in place: the same object, a new look. Its shown look is checked too)
    const n = (last.given === preset) && (last.size === size) && (last.grid === grid) && (last.quality === quality)
      && (last.look === JSON.stringify(preset.look ?? null) + JSON.stringify(preset.palette ?? null) + JSON.stringify(preset.outline ?? null))
      ? null : normalizePreset(preset);
    if ( n ) {
      this.#last = {given: preset, size, grid, quality, preset: n, px: Math.max(8, (size ?? n.token.size) * grid),
        look: JSON.stringify(preset.look ?? null) + JSON.stringify(preset.palette ?? null) + JSON.stringify(preset.outline ?? null)};
    }
    preset = this.#last.preset;
    const px = this.#last.px;
    if ( !this.#sprite || this.#sprite.destroyed || (this.#sprite.parent !== o) ) {
      this.#release();
      this.#sprite = o.addChild(new PIXI.Sprite());
      this.#sprite.anchor?.set(0.5, 0.5);
      this.#sprite.eventMode = "none";
    }
    const key = this.#last.key ??= LiveTextures.keyOf(preset, 0, px);
    if ( key !== this.#key ) {
      if ( this.#key ) LiveTextures.release(this.#key, USER);
      this.#sprite.texture = LiveTextures.acquire(preset, USER, {px});
      this.#key = key;
    }
    this.#sprite.width = px;
    this.#sprite.height = px;
    this.#sprite.position.set(p.x, p.y);
    this.#sprite.alpha = 0.6;
    this.#sprite.visible = true;
    if ( this.#ring && !this.#ring.destroyed ) this.#ring.clear();
  }

  /** Show a ring at a point (where an emitter would go). */
  static ring(p, radius) {
    const o = overlay();
    if ( !o ) return;
    if ( !this.#ring || this.#ring.destroyed || (this.#ring.parent !== o) ) this.#ring = o.addChild(new PIXI.Graphics());
    const s = 1 / (canvas.stage?.scale?.x || 1);
    this.#ring.clear();
    this.#ring.lineStyle(2 * s, 0xffe27a, 0.9);
    this.#ring.drawCircle(p.x, p.y, radius);
    this.#ring.lineStyle(1 * s, 0xffe27a, 0.9);
    this.#ring.moveTo(p.x - (6 * s), p.y);
    this.#ring.lineTo(p.x + (6 * s), p.y);
    this.#ring.moveTo(p.x, p.y - (6 * s));
    this.#ring.lineTo(p.x, p.y + (6 * s));
    if ( this.#sprite && !this.#sprite.destroyed ) this.#sprite.visible = false;
  }

  static #release() {
    if ( this.#key ) LiveTextures.release(this.#key, USER);
    this.#key = null;
  }

  static hide() {
    this.#release();
    if ( this.#sprite && !this.#sprite.destroyed ) this.#sprite.destroy();
    this.#sprite = null;
    if ( this.#ring && !this.#ring.destroyed ) this.#ring.destroy();
    this.#ring = null;
  }
}
