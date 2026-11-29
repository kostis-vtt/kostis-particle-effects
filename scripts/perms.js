// What players may do with particle effects. The GM decides on the hub's Permissions page (Configure Settings →
// Kostis's Flying Paths, or the launcher); the world setting "Players can cast effects" is the default for placing
// and casting, so worlds keep working as they did. GMs may always do everything. Checked on the GM's side again for
// anything a player asks the GM to do.

import {HUB_ID, MODULE_ID} from "./const.js";

export const PERM = {
  /** Place particles, and change their own (shape, collision lines, auras and emitters on their own tokens). */
  place: "kpe.place",
  /** Cast effects (the Cast tool, dnd5e items). */
  cast: "kpe.cast",
  /** Save their own designs to the library, and delete them. */
  library: "kpe.library",
  /** Change the built-in designs and anyone's. */
  libraryAll: "kpe.libraryAll"
};

const hub = () => game.modules.get(HUB_ID)?.api ?? null;

/** The old world switch: the default for placing and casting. */
const playersCast = () => {
  try {
    return !!game.settings.get(MODULE_ID, "playersCanCast");
  } catch(err) {
    return false;
  }
};

/** Register what players can be allowed to do (in the hub's register hook). */
export function registerPermissions(kfp) {
  const reg = kfp?.permissions?.register;
  if ( typeof reg !== "function" ) return;
  const fromSwitch = () => (playersCast() ? "PLAYER" : "GAMEMASTER");
  reg({id: PERM.place, module: MODULE_ID, label: "KPE.Perm.Place", hint: "KPE.Perm.PlaceHint", default: fromSwitch});
  reg({id: PERM.cast, module: MODULE_ID, label: "KPE.Perm.Cast", hint: "KPE.Perm.CastHint", default: fromSwitch});
  reg({id: PERM.library, module: MODULE_ID, label: "KPE.Perm.Library", hint: "KPE.Perm.LibraryHint", default: "GAMEMASTER"});
  reg({id: PERM.libraryAll, module: MODULE_ID, label: "KPE.Perm.LibraryAll", hint: "KPE.Perm.LibraryAllHint", default: "GAMEMASTER"});
}

/**
 * May this user do it? (Without the hub's permissions: GMs, and players while the world switch is on, for placing and
 * casting.)
 */
export function can(user, id) {
  user ??= game.user;
  if ( !user ) return false;
  if ( user.isGM ) return true;
  const h = hub();
  if ( typeof h?.can === "function" ) return h.can(user, id);
  return ((id === PERM.place) || (id === PERM.cast)) && playersCast();
}

/** Throw a message the player sees unless they may (the GM's side of their request). */
export function assertCan(user, id) {
  if ( can(user, id) ) return;
  const assert = hub()?.permissions?.assert;
  if ( typeof assert === "function" ) assert(user, id);
  throw new Error(game.i18n.localize("KFP.Permissions.Denied"));
}

/** Anything at all the user may do here (the window is offered then). */
export const canAny = (user=game.user) => Object.values(PERM).some(id => can(user, id));
