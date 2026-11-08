// dnd5e: using an item (casting a spell, making an attack) plays its particle effect, from its owner's token at your
// targets, or on the area it placed. Each item can choose its effect in its sheet (Details tab); by default an item
// plays the effect with its own name ("Fireball" plays Fireball). A world setting turns it off.

import {MODULE_ID} from "./const.js";
import {Library} from "./library.js";
import {effectNeedsTargets} from "./caster.js";

export const SETTING_CAST_ON_USE = "castOnUse";

/** Item flag: which effect the item plays ("auto": the one with its name; "none"; or an effect id). */
export const FLAG_ITEM_EFFECT = "effect";

const api = () => game.modules.get(MODULE_ID).api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** The effect named like an item, if there is one. */
function namedLike(item) {
  const name = String(item?.name ?? "").trim().toLowerCase();
  return name ? Library.all("effects").find(e => e.name.trim().toLowerCase() === name) ?? null : null;
}

/** The effect an item plays when used, or null. */
export function effectForItem(item) {
  const choice = item?.getFlag?.(MODULE_ID, FLAG_ITEM_EFFECT) ?? "auto";
  if ( choice === "none" ) return null;
  if ( choice !== "auto" ) return Library.get("effects", choice);
  return namedLike(item);
}

/** Where an area placed by the item is (a circle's middle; the middle of a cone, a line or a square). */
export function templatePoint(template) {
  const t = template?.document ?? template;
  if ( !t || !Number.isFinite(t.x) || !Number.isFinite(t.y) ) return null;
  if ( (t.t === "circle") || !Number.isFinite(t.distance) ) return {x: t.x, y: t.y};
  const perUnit = (canvas.dimensions?.size ?? 100) / (canvas.dimensions?.distance || 5);
  const a = ((t.direction ?? 0) * Math.PI) / 180;
  const half = (t.distance * perUnit) / 2;
  return {x: t.x + (Math.cos(a) * half), y: t.y + (Math.sin(a) * half)};
}

/** The token on the viewed scene that used the item. */
function casterOf(actor) {
  if ( actor?.token?.parent === canvas.scene ) return actor.token;
  return actor?.getActiveTokens?.(false, true)?.find(d => d.parent === canvas.scene) ?? null;
}

/** dnd5e.postUseActivity: an item was used here. Play its effect. */
export async function onUseActivity(activity, _config, results) {
  if ( !game.settings.get(MODULE_ID, SETTING_CAST_ON_USE) || !canvas?.ready ) return;
  if ( !game.user.isGM && !game.settings.get(MODULE_ID, "playersCanCast") ) return;
  const item = activity?.item;
  const effect = effectForItem(item);
  if ( !effect ) return;
  const caster = casterOf(item.actor);
  // (dnd5e lists each placed area as the list of documents it made)
  let point = templatePoint([results?.templates ?? []].flat(2)[0]);
  // An effect that appears on a spot, with no area placed: on the first target, else on the caster
  if ( !point && (effect.spawnAt === "point") ) {
    const t = [...game.user.targets][0] ?? caster?.object;
    if ( t ) point = t.center ?? null;
  }
  // (An effect that flies at targets, used with none targeted: nothing to fly at, and nothing to warn about either:
  // the item was used, not the effect)
  if ( !point && !game.user.targets?.size && effectNeedsTargets(effect) ) return;
  await api().cast(effect, {caster, ...(point ? {point} : {})});
}

/** A "Particle effect" choice in the item's sheet (Details tab). */
export function addItemSheetField(app, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  const item = app?.document ?? app?.item;
  if ( !root || (item?.documentName !== "Item") || !app.isEditable ) return;
  const tab = root.querySelector('.tab[data-tab="details"]');
  if ( !tab || tab.querySelector(".kpe-item-effect") ) return;
  const choice = item.getFlag(MODULE_ID, FLAG_ITEM_EFFECT) ?? "auto";
  const named = namedLike(item);
  const options = [
    `<option value="auto" ${choice === "auto" ? "selected" : ""}>${esc(named ? `Automatic: “${named.name}” (same name)` : "Automatic: none has this name")}</option>`,
    `<option value="none" ${choice === "none" ? "selected" : ""}>None</option>`,
    ...Library.all("effects").map(e => `<option value="${esc(e.id)}" ${e.id === choice ? "selected" : ""}>${esc(e.name)}${e.builtin ? "" : " ★"}</option>`)
  ];
  const field = document.createElement("fieldset");
  field.className = "kpe-item-effect";
  field.innerHTML = `<legend>Particle effect</legend>
    <div class="form-group"><label>When used, play</label>
      <div class="form-fields"><select data-kpe-item-effect>${options.join("")}</select></div>
      <p class="hint">Kostis's Particle Effects: the effect played when this item is used, from its owner's token at your
      targets (or on the area it places). Automatic plays the effect with the same name as the item.</p></div>`;
  field.querySelector("select").addEventListener("change", async event => {
    event.stopPropagation();
    const v = event.target.value;
    if ( v === "auto" ) await item.unsetFlag(MODULE_ID, FLAG_ITEM_EFFECT);
    else await item.setFlag(MODULE_ID, FLAG_ITEM_EFFECT, v);
  });
  tab.append(field);
}

/** Set it up (on dnd5e worlds only). */
export function registerDnd5e() {
  if ( game.system?.id !== "dnd5e" ) return;
  game.settings.register(MODULE_ID, SETTING_CAST_ON_USE, {
    name: "KPE.Settings.CastOnUse.Name", hint: "KPE.Settings.CastOnUse.Hint",
    scope: "world", config: true, type: Boolean, default: true
  });
  // (A hook returning false stops dnd5e's own next steps: this one never does)
  Hooks.on("dnd5e.postUseActivity", (activity, config, results) => {
    onUseActivity(activity, config, results).catch(err => console.error(`${MODULE_ID} | effect on item use`, err));
  });
  Hooks.on("renderItemSheet5e", (app, element) => addItemSheetField(app, element));
}
