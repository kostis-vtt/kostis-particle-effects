// The tokens the user selected on the map. Foundry releases them when the Kostis's Flying Paths controls are
// activated; the hub remembers the last selection so tools that act on "the selected tokens" still find them.

import {FLAG_PARTICLE, HUB_ID, MODULE_ID} from "./const.js";

/** @returns {Token[]} */
export function selectedTokens() {
  if ( !canvas?.ready ) return [];
  const hub = game.modules.get(HUB_ID)?.api?.selection;
  return hub ? hub.tokens() : [...(canvas.tokens?.controlled ?? [])];
}

/** Make these the selected tokens (picked with the mouse in a tool, while Foundry's token controls are not in use). */
export function selectTokens(tokens) {
  const hub = game.modules.get(HUB_ID)?.api?.selection;
  if ( hub?.set ) hub.set(tokens);
}

/**
 * The token under a point of the map (the smallest, where they overlap), or null.
 * @param {{x: number, y: number}} p
 * @param {(token: Token) => boolean} [filter]
 * @returns {Token|null}
 */
export function tokenAt(p, filter=null) {
  const hits = (canvas.tokens?.placeables ?? []).filter(t => t.visible && !t.isPreview && (t.bounds?.contains?.(p.x, p.y) ?? false)
    && (!filter || filter(t)));
  hits.sort((a, b) => (a.w * a.h) - (b.w * b.h));
  return hits[0] ?? null;
}

/** A particle under a point that this user may change, or null. */
export const particleAt = p => tokenAt(p, t => !!t.document.getFlag(MODULE_ID, FLAG_PARTICLE) && t.document.isOwner);

/**
 * Token documents from what callers hand over: tokens, documents or ids (on the scene given, else the viewed one), one
 * or a list. With a scene, only its tokens.
 */
export function tokenDocs(list, scene=null) {
  const items = (Array.isArray(list) || (list instanceof Set)) ? [...list] : ((list == null) ? [] : [list]);
  return items.map(t => (typeof t === "string" ? (scene ?? canvas.scene)?.tokens.get(t) : (t?.document ?? t)))
    .filter(d => (d?.documentName === "Token") && (!scene || (d.parent === scene)));
}
