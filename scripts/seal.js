// Seals: a rune circle turned into an effect wall in the same look, on Foundry walls you can move to stretch it over a
// whole room. Its glyph band, the rings either side of it and the star inside become the wall's line and layers.

import {DEL, FLAG_PARTICLE, FLAG_WALLS, MODULE_ID, NO_HISTORY} from "./const.js";
import {normalizePreset} from "./presets.js";
import {Walls} from "./walls-api.js";
import {shapeLoops} from "./shape-frame.js";
import {copies, recreate, remember, removeTokens} from "./undo.js";

/** The middle of a rune circle's glyph band, as a share of its image's radius (see rune() in the shader). */
const BAND = 0.93;

/**
 * A wall look from a rune circle's look.
 * @param {object} preset    A normalized particle preset
 * @param {number} radius    The seal's radius in squares (the middle of its glyph band)
 */
export function sealLook(preset, radius) {
  const L = preset.look;
  const width = Math.min(1.2, Math.max(0.25, radius * 0.22));
  const sides = Math.max(3, Math.round(L.shape));
  return {
    style: "runes", palette: [...preset.palette], seed: preset.seed, width,
    speed: Math.max(-6, Math.min(6, L.spin * 1.5)), glow: Math.min(1.5, L.glow + 0.3), alpha: L.alpha,
    layers: [
      {kind: "line", style: "beam", width: width * 0.28, offset: -width * 0.9, glow: 1},
      {kind: "line", style: "beam", width: width * 0.22, offset: width * 0.7, glow: 0.9},
      // The circle's star: every second point from five up, like the particle
      {kind: "star", style: "beam", width: width * 0.3, points: sides, step: sides >= 5 ? 2 : 1, inset: 0.12}
    ]
  };
}

/**
 * Where a seal's walls go: round its glyph band (for a molded circle, the band follows its shape), on the map.
 * @returns {{points: number[], closed: boolean}[]}
 */
export function sealPath(doc, preset) {
  return shapeLoops(doc, preset.look.size * BAND, {preset}).filter(loop => loop.length >= 3)
    .map(loop => ({points: [...loop, loop[0]].flatMap(p => [p.x, p.y]), closed: true}));
}

/**
 * Turn a rune circle into a seal on the same spot: Foundry walls round its glyph band, carrying an effect wall in the
 * circle's look (move their ends on the Walls layer to stretch it over a room). They stop nothing until you change
 * their kind. The particle goes away; one Ctrl+Z brings it back.
 * @param {TokenDocument} doc
 * @param {object} [options]
 * @param {object} [options.preset]   The look to use (an unsaved edit), else the particle's own
 * @returns {Promise<object|null>}   The new effect wall
 */
export async function particleToSeal(doc, {preset}={}) {
  const data = doc?.getFlag(MODULE_ID, FLAG_PARTICLE);
  if ( !data?.preset ) return null;
  preset = normalizePreset(preset ?? data.preset);
  const scene = doc.parent;
  const grid = scene.dimensions?.size ?? 100;
  const radius = (Math.min(doc.width, doc.height) / 2) * preset.look.size * BAND;
  const name = preset.name;
  const built = await Walls.build({name, look: sealLook(preset, radius), elevation: doc.elevation ?? 0}, sealPath(doc, preset),
    {scene, blocks: "none", tolerance: grid * 0.04, record: false});
  if ( !built ) return null;
  const before = copies([doc]);
  await removeTokens(scene, [doc.id]);
  remember(game.i18n.format("KPE.Undo.Seal", {name}), async () => {
    const live = built.walls.filter(id => scene.walls.has(id));
    if ( live.length ) await scene.deleteEmbeddedDocuments("Wall", live, {[NO_HISTORY]: true});
    await scene.update({flags: {[MODULE_ID]: {[FLAG_WALLS]: {[built.wall.id]: DEL()}}}}, {render: false});
    await recreate(scene, before);
  }, scene);
  // Its walls, picked: drag their ends to reshape it
  if ( scene === canvas.scene ) {
    Walls.select(built.wall.id);
    ui.notifications.info("KPE.Info.Sealed", {localize: true});
  }
  return built.wall;
}
