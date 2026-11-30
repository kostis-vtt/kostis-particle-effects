// This module's chapter of the family's guide (Kostis's Flying Paths' searchable guide: the ? buttons). Its pages are
// plain HTML in manual/<language>/<file>.html (the hub falls back to English when a language has none); the section
// titles are keys in lang/en.json. The map tools, the window's Help panel and the Walls controls open it at a section.

import {HUB_ID, MODULE_ID} from "./const.js";

/** The chapter's sections, in reading order (id: what links and tools point at; file: its page). */
export const MANUAL_SECTIONS = [
  {id: "start", title: "KPE.Manual.Start", file: "start.html"},
  {id: "window", title: "KPE.Manual.Window", file: "window.html"},
  {id: "studio", title: "KPE.Manual.Studio", file: "studio.html"},
  {id: "particles", title: "KPE.Manual.Particles", file: "particles.html"},
  {id: "shaping", title: "KPE.Manual.Shaping", file: "shaping.html"},
  {id: "collision", title: "KPE.Manual.Collision", file: "collision.html"},
  {id: "seen", title: "KPE.Manual.Seen", file: "seen.html"},
  {id: "scene", title: "KPE.Manual.Scene", file: "scene.html"},
  {id: "control", title: "KPE.Manual.Control", file: "control.html"},
  {id: "emitters", title: "KPE.Manual.Emitters", file: "emitters.html"},
  {id: "effects", title: "KPE.Manual.Effects", file: "effects.html"},
  {id: "motion", title: "KPE.Manual.Motion", file: "motion.html"},
  {id: "walls", title: "KPE.Manual.Walls", file: "walls.html"},
  {id: "walls-draw", title: "KPE.Manual.WallsDraw", file: "walls-draw.html"},
  {id: "walls-look", title: "KPE.Manual.WallsLook", file: "walls-look.html"},
  {id: "seals", title: "KPE.Manual.Seals", file: "seals.html"},
  {id: "drag", title: "KPE.Manual.Drag", file: "drag.html"},
  {id: "sharing", title: "KPE.Manual.Sharing", file: "sharing.html"},
  {id: "players", title: "KPE.Manual.Players", file: "players.html"},
  {id: "dnd5e", title: "KPE.Manual.Dnd5e", file: "dnd5e.html"},
  {id: "settings", title: "KPE.Manual.Settings", file: "settings.html"},
  {id: "performance", title: "KPE.Manual.Performance", file: "performance.html"},
  {id: "trouble", title: "KPE.Manual.Trouble", file: "trouble.html"},
  {id: "api", title: "KPE.Manual.Api", file: "api.html"}
];

/** Where a tool or a button points in the guide (a tool def's `manual`). */
export const manualRef = section => ({module: MODULE_ID, section});

/** The section of the guide for each view of the Particle Effects window (its Help panel's button). */
export const VIEW_SECTIONS = {library: "studio", scene: "scene", walls: "walls"};

/** Register the chapter with the hub (in its kostisFlyingPaths.register hook). False when the hub has no guide. */
export function registerManual(kfp) {
  if ( typeof kfp?.manual?.register !== "function" ) return false;
  kfp.manual.register({
    module: MODULE_ID, title: "KPE.Manual.Title", icon: "fa-solid fa-wand-sparkles", order: 20,
    sections: MANUAL_SECTIONS.map(s => ({...s}))
  });
  return true;
}

/** Does the hub have the guide (an older hub has none)? */
export const hasGuide = () => typeof game.modules.get(HUB_ID)?.api?.manual?.open === "function";

/** Open the guide at one of this chapter's sections (the first one when it isn't known). */
export function openGuide(section) {
  const manual = game.modules.get(HUB_ID)?.api?.manual;
  if ( typeof manual?.open !== "function" ) return null;
  const known = MANUAL_SECTIONS.some(s => s.id === section);
  return manual.open({module: MODULE_ID, section: known ? section : MANUAL_SECTIONS[0].id});
}
