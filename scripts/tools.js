// Tools in the shared "Kostis's Flying Paths" scene controls: one button for the Particle Effects window, then the
// tools that make things (place, cast, emitters, walls) and the ones that change them (mold, collision). Each has a
// guide (what every click does, with buttons for everything) shown while it is in use, and as its hover card.

import {FLAG_EMITTERS, HUB_ID, MODULE_ID} from "./const.js";
import {State} from "./state.js";
import {Library} from "./library.js";
import {MoldTool} from "./mold-tool.js";
import {WallShapeTool} from "./wall-tools.js";
import {CollisionTool} from "./collision-tool.js";
import {Ghost} from "./ghost.js";
import {selectTokens, selectedTokens, tokenAt} from "./selection.js";
import {reopenAfterMapWork} from "./window-ui.js";

const api = () => game.modules.get(MODULE_ID).api;
const refreshGuide = () => game.modules.get(HUB_ID)?.api?.guide?.refresh?.();
const playersCast = () => game.settings.get(MODULE_ID, "playersCanCast");

export const SETTING_PLACE_SNAP = "placeSnap";

/** Places snap to the middle of a square: the guide's switch, or Shift for the opposite. */
function placeSnap(event) {
  let on = false;
  try {
    on = game.settings.get(MODULE_ID, SETTING_PLACE_SNAP) === true;
  } catch(err) {
    on = false;
  }
  return on !== !!event?.shiftKey;
}

/** A click's (or a drop's) point, snapped to the middle of a square when asked: the switch, or Shift for the opposite. */
export function pointOf(event, p) {
  if ( !placeSnap(event) || !canvas.grid?.getSnappedPoint ) return p;
  return canvas.grid.getSnappedPoint(p, {mode: CONST.GRID_SNAPPING_MODES.CENTER});
}

const snapSquareOption = () => ({label: "Snap to the middle of a square", checked: placeSnap(null),
  onChange: on => game.settings.set(MODULE_ID, SETTING_PLACE_SNAP, !!on), hint: "Hold Shift to do the opposite for one click"});

/** The Cast tool: the next click picks the token the cast comes from (instead of casting). */
export const castPick = {on: false};

/** Target a token, or stop targeting it (others stay targeted). */
export function toggleTarget(token) {
  if ( !token?.setTarget ) return;
  token.setTarget(!game.user.targets?.has(token), {releaseOthers: false});
  refreshGuide();
}

/** A button that opens the Particle Effects window on one of its views (to choose what the tool uses). */
const chooseIn = (label, view, tab) => ({label, icon: "fa-solid fa-wand-sparkles",
  hint: "Pick it in the window (or drag one from there straight onto the map)", run: () => api().openWindow({view, tab})});

/** What every map tool's guide has: Undo, and the way back to the window. */
function commonActions() {
  const history = game.modules.get(HUB_ID)?.api?.history;
  const step = history?.peek?.();
  return [
    {label: "Undo", icon: "fa-solid fa-rotate-left", disabled: !step, hint: step ? `Undo: ${step.label}` : "Nothing to undo",
      run: () => history?.undo?.()},
    {label: "Back to the window", icon: "fa-solid fa-window-restore", hint: "The Particle Effects window, as you left it",
      run: () => api().openWindow()}
  ];
}

/** A map tool's guide with the common buttons added. */
const withCommon = help => () => {
  const h = typeof help === "function" ? help() : help;
  return h ? {...h, actions: [...(h.actions ?? []), ...commonActions()]} : h;
};

export function registerTools(kfp) {
  /** A map tool: its guide has Undo and Back to the window, and its Done brings back the window it was started from. */
  const mapTool = def => kfp.registerTool({...def, help: withCommon(def.help), done: () => {
    kfp.activateTool("kfpSelect");
    reopenAfterMapWork();
  }});

  kfp.registerTool({
    name: "kpeWindow", submodule: MODULE_ID, order: 10, button: true,
    title: "KPE.Tools.Window", icon: "fa-solid fa-wand-sparkles",
    visible: () => game.user.isGM || playersCast(),
    help: {
      intro: "Opens the Particle Effects window where you left it: the studio (every look, emitter, effect and wall style), the scene's particles, or its effect walls (switch with the buttons at its top).",
      lines: [{how: "Drag a card from the studio", what: "onto the map to place it (a wall style onto a wall, an effect onto a token)"}]
    },
    onChange: () => api().openWindow()
  });

  // Making things
  mapTool({
    name: "kpePlace", submodule: MODULE_ID, order: 11,
    title: "KPE.Tools.Place", icon: "fa-solid fa-circle-nodes",
    visible: () => game.user.isGM || playersCast(),
    help: () => ({
      title: "Place particles", icon: "fa-solid fa-circle-nodes",
      intro: "Places the particle chosen in the studio as a token, where you click. A see-through copy follows the pointer.",
      status: State.current("particles")?.name ?? "",
      lines: [
        {how: "Click", what: "places it (as many as you like)"},
        {how: "Shift-click", what: "the opposite of the snap switch below, for that click"},
        {how: "Undo", what: "each one is one step (the History button, or Ctrl+Z)"}
      ],
      actions: [chooseIn("Choose another particle", "library", "particles")],
      options: [snapSquareOption()]
    }),
    canvas: {
      move: (event, p) => Ghost.show(State.current("particles"), pointOf(event, p)),
      click: async (event, p) => {
        const preset = State.current("particles");
        if ( preset ) await api().spawn(preset, pointOf(event, p));
      },
      deactivate: () => Ghost.hide()
    }
  });
  mapTool({
    name: "kpeCast", submodule: MODULE_ID, order: 12,
    title: "KPE.Tools.Cast", icon: "fa-solid fa-wand-magic-sparkles",
    visible: () => game.user.isGM || playersCast(),
    help: () => {
      const effect = State.current("effects");
      const atPoint = effect?.spawnAt === "point";
      const caster = selectedTokens()[0]?.name ?? null;
      const n = game.user.targets?.size ?? 0;
      const status = castPick.on ? "Click the token to cast from"
        : [effect?.name, caster ? `from ${caster}` : "no caster picked", atPoint ? null : `${n} target${n === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
      return {
        title: "Cast", icon: "fa-solid fa-wand-magic-sparkles",
        intro: atPoint ? "Casts the effect chosen in the studio where you click."
          : "Casts the effect chosen in the studio from the caster at the tokens you target.",
        status,
        lines: [
          {how: "Click", what: atPoint ? "casts it there" : "casts it (from the caster, at your targets)"},
          {how: "Right-click a token", what: "targets it; right-click it again to stop"},
          {how: "Pick the caster", what: "press the button below, then click the token it comes from (a token you selected before switching to these controls is used too)"},
          {how: "Undo", what: "each cast is one step (the History button, or Ctrl+Z)"}
        ],
        actions: [
          {label: castPick.on ? "Stop picking" : "Pick the caster", icon: "fa-solid fa-user-check", primary: castPick.on,
            hint: "Then click the token the cast comes from", run: () => {
              castPick.on = !castPick.on;
            }},
          {label: "Clear targets", icon: "fa-solid fa-bullseye", disabled: !n, run: () => canvas.tokens?.setTargets?.([], {mode: "replace"})},
          chooseIn("Choose another effect", "library", "effects")
        ],
        options: atPoint ? [snapSquareOption()] : []
      };
    },
    canvas: {
      move: (event, p) => {
        const effect = State.current("effects");
        if ( castPick.on || (effect?.spawnAt !== "point") ) return Ghost.hide();
        const particle = Library.get("particles", effect.particle);
        // (As big as the cast will be: the effect's own size, or its particle's)
        Ghost.show(particle, pointOf(event, p), {size: effect.size ?? particle?.token?.size});
      },
      click: async (event, p) => {
        if ( castPick.on ) {
          const t = tokenAt(p, tok => tok.document.isOwner);
          if ( !t ) return ui.notifications.info("KPE.Info.PickCaster", {localize: true});
          selectTokens([t]);
          castPick.on = false;
          return refreshGuide();
        }
        const effect = State.current("effects");
        if ( effect ) await api().cast(effect, {point: pointOf(event, p)});
      },
      rightClick: (_event, p) => toggleTarget(tokenAt(p)),
      deactivate: () => {
        castPick.on = false;
        Ghost.hide();
      }
    }
  });
  mapTool({
    name: "kpeEmitter", submodule: MODULE_ID, order: 13,
    title: "KPE.Tools.Emitter", icon: "fa-solid fa-fire-flame-curved",
    visible: () => game.user.isGM,
    help: () => {
      const emitter = State.current("emitters");
      return {
        title: "Place emitters", icon: "fa-solid fa-fire-flame-curved",
        intro: "Places the emitter chosen in the studio on the map (a smoking chimney, fireflies over a pond). A burst plays once where you click.",
        status: emitter?.name ?? "",
        lines: [
          {how: "Click", what: emitter?.oneShot ? "plays the burst there" : "places it there"},
          {how: "Right-click near one", what: "removes the nearest fixed emitter (within a square)"},
          {how: "Onto a token", what: "drag an emitter from the studio onto a token to attach it (it follows the token)"}
        ],
        actions: [chooseIn("Choose another emitter", "library", "emitters")],
        options: [snapSquareOption()]
      };
    },
    canvas: {
      move: (event, p) => Ghost.ring(pointOf(event, p), (canvas.dimensions?.size ?? 100) * 0.3),
      click: async (event, p) => {
        const emitter = State.current("emitters");
        if ( !emitter ) return;
        if ( emitter.oneShot ) return api().burst(emitter, pointOf(event, p));
        await api().placeEmitter(pointOf(event, p), emitter);
      },
      rightClick: async (_event, p) => {
        // Remove the nearest fixed emitter within one square
        const list = Object.entries(canvas.scene.getFlag(MODULE_ID, FLAG_EMITTERS) ?? {});
        let best = null;
        let bestD = canvas.dimensions.size;
        for ( const [id, e] of list ) {
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if ( d < bestD ) {
            bestD = d;
            best = id;
          }
        }
        if ( best ) await api().removeSceneEmitter(best);
      },
      deactivate: () => Ghost.hide()
    }
  });
  mapTool({
    name: "kpeWallShape", submodule: MODULE_ID, order: 14,
    title: "KPE.Tools.WallShape", icon: "fa-solid fa-draw-polygon",
    visible: () => game.user.isGM,
    help: () => WallShapeTool.help(),
    canvas: WallShapeTool.handlers
  });

  // Changing them
  mapTool({
    name: "kpeMold", submodule: MODULE_ID, order: 15,
    title: "KPE.Tools.Mold", icon: "fa-solid fa-hand",
    visible: () => game.user.isGM || playersCast(),
    help: () => MoldTool.help(),
    canvas: MoldTool.handlers
  });
  mapTool({
    name: "kpeCollision", submodule: MODULE_ID, order: 16,
    title: "KPE.Tools.Collision", icon: "fa-solid fa-person-walking-dashed-line-arrow-right",
    visible: () => game.user.isGM || playersCast(),
    help: () => CollisionTool.help(),
    canvas: CollisionTool.handlers
  });
  kfp.registerTool({
    name: "kpeClear", submodule: MODULE_ID, order: 19, button: true,
    title: "KPE.Tools.Clear", icon: "fa-solid fa-broom",
    visible: () => game.user.isGM,
    help: {intro: "Removes every particle, aura and emitter from this scene (it asks first; Ctrl+Z brings them back)."},
    onChange: () => api().clearScene({confirm: true})
  });
}

