// "Reduce flashing": pulsing looks and lightning calmed for viewers who need it (a setting of their own; by default,
// their browser's "reduce motion").

import {MODULE_ID} from "./const.js";

export const SETTING_CALM = "calm";

/** This viewer asked for less flashing (the setting; by default, their browser's "reduce motion"). */
export function calmOn() {
  try {
    return game.settings.get(MODULE_ID, SETTING_CALM) === true;
  } catch(err) {
    return false;
  }
}

/** The browser asks for reduced motion (the setting's default). */
export const prefersCalm = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

/** A particle look as this viewer sees it: pulsing and sparkling toned down when they asked for less flashing. */
export function calmPreset(preset) {
  if ( !calmOn() || !preset?.look ) return preset;
  const l = preset.look;
  return {...preset, look: {...l, pulse: (l.pulse ?? 0) * 0.3, pulseRate: Math.min(l.pulseRate ?? 0.5, 0.5), sparkle: (l.sparkle ?? 0) * 0.4}};
}

/** A wall look as this viewer sees it: pulses and lightning slowed and softened. */
export function calmWallLook(look) {
  if ( !calmOn() || !look ) return look;
  const calm = l => ({...l, pulse: (l.pulse ?? 0) * 0.3, pulseRate: Math.min(l.pulseRate ?? 0.5, 0.5),
    speed: (l.style === "lightning") ? (l.speed ?? 1) * 0.35 : l.speed});
  return {...calm(look), layers: (look.layers ?? []).map(calm)};
}

