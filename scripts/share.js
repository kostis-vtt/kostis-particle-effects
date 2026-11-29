// Designs out of the studio: onto the hotbar as macros, and to and from files (to share them, or carry them to another
// world).

import {MODULE_ID} from "./const.js";
import {loc} from "./i18n.js";
import {Library} from "./library.js";
import {DRAG_TYPE} from "./drop.js";

/* -------------------------------------------- */
/*  Hotbar                                      */
/* -------------------------------------------- */

/** What a macro made from a studio card does (it uses the module's API, so it keeps working as the module changes). */
function macroCommand(tab, id) {
  const api = `game.modules.get("${MODULE_ID}")?.api`;
  const ref = JSON.stringify(id);
  // (An effect is cast from the selected token at your targets; the rest picks the item for its map tool)
  return tab === "effects" ? `${api}?.cast(${ref});` : `${api}?.use(${JSON.stringify(tab)}, ${ref});`;
}

const MACRO_ICONS = {particles: "icons/svg/sun.svg", emitters: "icons/svg/fire.svg", effects: "icons/svg/lightning.svg",
  walls: "icons/svg/wall-direction.svg"};

/**
 * hotbarDrop: a studio card dropped on the hotbar becomes a macro there. (Foundry v14 may ask the GM to approve a
 * script macro a player makes.)
 * @returns {false|void}   false: handled here
 */
export function onHotbarDrop(_hotbar, data, slot) {
  if ( data?.type !== DRAG_TYPE ) return;
  const item = data.data ?? Library.get(data.tab, data.id);
  if ( !item ) return false;
  createMacro(data.tab, item, slot).catch(err => {
    console.error(`${MODULE_ID} | hotbar macro`, err);
    ui.notifications?.error(err.message);
  });
  return false;
}

async function createMacro(tab, item, slot) {
  const command = macroCommand(tab, item.id);
  // (The same macro again is reused, not made twice)
  let macro = game.macros?.find?.(m => (m.command === command) && m.isOwner);
  macro ??= await Macro.implementation.create({
    name: item.name, type: "script", img: MACRO_ICONS[tab] ?? "icons/svg/dice-target.svg", command,
    flags: {[MODULE_ID]: {macro: {tab, id: item.id}}}
  });
  if ( macro ) await game.user.assignHotbarMacro(macro, slot);
  return macro;
}

/* -------------------------------------------- */
/*  Files                                       */
/* -------------------------------------------- */

const TABS = ["particles", "emitters", "effects", "walls"];

/**
 * The user's own designs (and built-ins changed in this world, with `builtins`), as a file's contents.
 * @param {string[]} [tabs]
 */
export function exportDesigns(tabs=TABS, {builtins=false}={}) {
  const out = {module: MODULE_ID, version: game.modules.get(MODULE_ID)?.version ?? null, designs: {}};
  for ( const tab of tabs ) {
    out.designs[tab] = Library.all(tab).filter(x => !x.builtin || (builtins && x.edited))
      .map(x => {
        const {by, edited, ...rest} = x;
        return rest;
      });
  }
  return out;
}

/** Save the user's designs to a file (a download). */
export function downloadDesigns(tabs=TABS) {
  const data = exportDesigns(tabs);
  const n = Object.values(data.designs).reduce((a, l) => a + l.length, 0);
  if ( !n ) return ui.notifications?.info("KPE.Share.NothingToExport", {localize: true});
  const name = `particle-effects-${tabs.length === 1 ? tabs[0] : "designs"}.json`;
  foundry.utils.saveDataToFile(JSON.stringify(data, null, 2), "application/json", name);
}

/**
 * Add the designs in a file's contents to the library, as new designs of this user's own (nothing is replaced: a
 * name already used gets a number). Each goes through the library (and its permissions).
 * @returns {Promise<number>}   How many were added
 */
export async function importDesigns(json) {
  let data = json;
  if ( typeof json === "string" ) data = JSON.parse(json);
  if ( (data?.module !== MODULE_ID) || (typeof data.designs !== "object") ) throw new Error(loc("KPE.Share.NotAFile"));
  let added = 0;
  for ( const tab of TABS ) {
    const list = Array.isArray(data.designs[tab]) ? data.designs[tab].slice(0, 200) : [];
    const names = new Set(Library.all(tab).map(x => x.name));
    for ( const raw of list ) {
      if ( !raw || (typeof raw !== "object") ) continue;
      const base = String(raw.name ?? loc("KPE.Library.ImportedName"));
      let name = base.slice(0, 80);
      for ( let k = 2; names.has(name); k++ ) name = `${base.slice(0, 74)} (${k})`;
      names.add(name);
      await Library.save(tab, {...raw, id: null, builtin: false, name}, {copy: true});
      added++;
    }
  }
  return added;
}

/** Pick a file and add its designs (mouse only: the browser's file chooser). */
export function chooseImport() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if ( !file ) return;
    try {
      const n = await importDesigns(await file.text());
      ui.notifications?.info(loc("KPE.Share.Imported", {count: n}));
    } catch(err) {
      ui.notifications?.error(err.message);
    }
  }, {once: true});
  input.click();
}
