// What the GM accepts from players through the relay. Players only reach the scene they are viewing, and their
// requests are trimmed to what the module itself would send (a player could send anything).

import {FLAG_EMITTERS, FLAG_PARTICLE, FLAG_SPAWN, HUB_ID, MODULE_ID} from "./const.js";
import {ownershipOf, particleActorId} from "./ownership.js";
import {ParticleTokens} from "./tokens.js";
import {LIFETIMES} from "./effect-presets.js";
import {normalizePreset} from "./presets.js";
import {loc} from "./i18n.js";

/** Most particles one request may make. */
export const RELAY_LIMIT = 48;

const finite = (v, d=0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const id = v => ((typeof v === "string") && /^[A-Za-z0-9]{1,32}$/.test(v) ? v : null);
const point = p => (p && (typeof p === "object") ? {x: finite(p.x), y: finite(p.y)} : null);

/** The scene a request is for (players: only the one they are viewing). */
export function playerScene(sceneId, user) {
  const scene = game.scenes.get(sceneId);
  if ( !scene ) throw new Error(loc("KPE.Error.NoScene"));
  if ( !user?.isGM && (user?.viewedScene !== scene.id) ) throw new Error(loc("KPE.Error.OtherScene"));
  return scene;
}

/** Emitters to attach: {[key]: {emitter: id}} only. */
function emittersOf(raw) {
  if ( !raw || (typeof raw !== "object") ) return undefined;
  const out = {};
  for ( const [k, e] of Object.entries(raw).slice(0, 4) ) {
    if ( id(k) && (typeof e?.emitter === "string") ) out[k] = {emitter: e.emitter.slice(0, 64)};
  }
  return Object.keys(out).length ? out : undefined;
}

/** A spawn request: placed particles (casts go through playerCast). */
export function playerSpawn(payload, user) {
  if ( user?.isGM ) return payload;
  const p = payload ?? {};
  return {
    preset: p.preset,
    sceneId: p.sceneId,
    centers: (Array.isArray(p.centers) ? p.centers : []).slice(0, RELAY_LIMIT).map(point).filter(Boolean),
    size: p.size == null ? undefined : Math.clamp(finite(p.size, 1), 0.1, 100),
    elevation: finite(p.elevation),
    disposition: [-2, -1, 0, 1].includes(p.disposition) ? p.disposition : undefined,
    emitters: emittersOf(p.emitters),
    name: typeof p.name === "string" ? p.name.slice(0, 80) : undefined
  };
}

/** A cast request. */
export function playerCast(payload, user) {
  if ( user?.isGM ) return payload;
  const p = payload ?? {};
  return {
    effect: p.effect,
    sceneId: p.sceneId,
    casterId: id(p.casterId),
    targetIds: (Array.isArray(p.targetIds) ? p.targetIds : []).map(id).filter(Boolean).slice(0, 24),
    point: point(p.point)
  };
}

/** A cast's bookkeeping on a restored particle: its own fields only. */
function spawnOf(raw, user) {
  if ( !raw || (typeof raw !== "object") ) return undefined;
  return {cast: id(raw.cast) ?? "restored", lifetime: raw.lifetime in LIFETIMES ? raw.lifetime : "forever",
    until: raw.until == null ? null : finite(raw.until), at: finite(raw.at), impact: typeof raw.impact === "string" ? raw.impact.slice(0, 64) : null,
    caster: id(raw.caster), by: user.id};
}

/**
 * Particles to bring back (undoing a removal): only particles the player made, with images the module made. They are
 * made again the way the module makes particles (its light, no vision, on the shared particle actor, controlled by
 * the player alone), keeping only where they were, how big and turned: nothing else a request carries is used.
 */
export function playerRestore(scene, data, user) {
  const list = (Array.isArray(data) ? data : []).filter(d => d && id(d._id) && !scene.tokens.has(d._id));
  if ( user?.isGM ) return list;
  const dir = `${game.modules.get(HUB_ID)?.api?.storage?.dir("particles") ?? ""}/`;
  return list.slice(0, RELAY_LIMIT).filter(d => {
    const p = d.flags?.[MODULE_ID]?.[FLAG_PARTICLE];
    // (Theirs: they made it, or they controlled it, the same as for removing one)
    const owned = Number(d.delta?.ownership?.[user.id] ?? d.delta?.ownership?.default ?? 0) >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
    return p && ((p.by === user.id) || owned) && String(d.texture?.src ?? "").startsWith(dir);
  }).map(d => {
    const mine = d.flags[MODULE_ID];
    const particle = mine[FLAG_PARTICLE];
    const preset = normalizePreset(particle.preset);
    // Back on the shared particle actor (when it exists), controlled by the player alone
    const actorId = particleActorId();
    const control = actorId ? {actorId, actorLink: false, delta: {ownership: ownershipOf([user.id])}} : {actorId: null, actorLink: false, delta: null};
    const size = v => Math.clamp(finite(v, preset.token.size), 0.1, 100);
    const scale = v => Math.clamp(finite(v, 1), 0.05, 20);
    const data = ParticleTokens.tokenData(preset, {scene, center: {x: 0, y: 0}, src: String(d.texture.src), size: size(d.width),
      elevation: finite(d.elevation), disposition: [-2, -1, 0, 1].includes(d.disposition) ? d.disposition : undefined,
      variant: [0, 1, 2].includes(particle.variant) ? particle.variant : 0, spawn: spawnOf(mine[FLAG_SPAWN], user),
      emitters: emittersOf(mine[FLAG_EMITTERS]), name: typeof d.name === "string" ? d.name.slice(0, 80) : undefined, by: user.id, control});
    data.texture.scaleX = scale(d.texture?.scaleX);
    data.texture.scaleY = scale(d.texture?.scaleY);
    return {...data, ...control, _id: d._id, x: finite(d.x), y: finite(d.y), width: size(d.width), height: size(d.height),
      rotation: finite(d.rotation) % 360, alpha: Math.clamp(finite(d.alpha, 1), 0, 1), detectionModes: []};
  });
}
