// Tools in the shared "Kostis's Flying Paths" scene controls: one button for the Particle Effects window, then the
// tools that make things (place, cast, emitters, walls) and the ones that change them (mold, collision). Each has a
// guide (what every click does, with buttons for everything) shown while it is in use, and as its hover card, and a
// section of the family's guide (`manual`: the ? in the tool's guide opens it).

import {FLAG_EMITTERS, HUB_ID, MODULE_ID} from "./const.js";
import {State} from "./state.js";
import {Library} from "./library.js";
import {MoldTool} from "./mold-tool.js";
import {WallShapeTool} from "./wall-tools.js";
import {CollisionTool} from "./collision-tool.js";
import {Ghost} from "./ghost.js";
import {selectTokens, selectedTokens, tokenAt} from "./selection.js";
import {reopenAfterMapWork} from "./window-ui.js";
import {PERM, can, canAny} from "./perms.js";
import {loc} from "./i18n.js";
import {manualRef} from "./manual.js";

const api = () => game.modules.get(MODULE_ID).api;
const refreshGuide = () => game.modules.get(HUB_ID)?.api?.guide?.refresh?.();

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

const snapSquareOption = () => ({label: loc("KPE.Guide.SnapSquare"), checked: placeSnap(null),
  onChange: on => game.settings.set(MODULE_ID, SETTING_PLACE_SNAP, !!on), hint: loc("KPE.Guide.SnapSquareHint")});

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
  hint: loc("KPE.Guide.ChooseHint"), run: () => api().openWindow({view, tab})});

/** What every map tool's guide has: Undo, and the way back to the window. */
function commonActions() {
  const history = game.modules.get(HUB_ID)?.api?.history;
  const step = history?.peek?.();
  return [
    {label: loc("KPE.Common.Undo"), icon: "fa-solid fa-rotate-left", disabled: !step, hint: step ? loc("KPE.Guide.UndoStep", {label: step.label}) : loc("KPE.Common.NothingToUndo"),
      run: () => history?.undo?.()},
    {label: loc("KPE.Guide.BackToWindow"), icon: "fa-solid fa-window-restore", hint: loc("KPE.Guide.BackToWindowHint"),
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
    name: "kpeWindow", submodule: MODULE_ID, manual: manualRef("window"), order: 10, button: true,
    title: "KPE.Tools.Window", icon: "fa-solid fa-wand-sparkles",
    visible: () => canAny(),
    help: () => ({
      intro: loc("KPE.Guide.Window.Intro"),
      lines: [{how: loc("KPE.Guide.Window.Drag"), what: loc("KPE.Guide.Window.DragWhat")}]
    }),
    onChange: () => api().openWindow()
  });

  // Making things
  mapTool({
    name: "kpePlace", submodule: MODULE_ID, manual: manualRef("particles"), order: 11,
    title: "KPE.Tools.Place", icon: "fa-solid fa-circle-nodes",
    visible: () => can(game.user, PERM.place),
    help: () => ({
      title: loc("KPE.Guide.Place.Title"), icon: "fa-solid fa-circle-nodes",
      intro: loc("KPE.Guide.Place.Intro"),
      status: State.current("particles")?.name ?? "",
      lines: [
        {how: loc("KPE.Guide.Click"), what: loc("KPE.Guide.Place.Click")},
        {how: loc("KPE.Guide.ShiftClick"), what: loc("KPE.Guide.ShiftClickWhat")},
        {how: loc("KPE.Common.Undo"), what: loc("KPE.Guide.Place.Undo")}
      ],
      actions: [chooseIn(loc("KPE.Guide.Place.Choose"), "library", "particles")],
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
    name: "kpeCast", submodule: MODULE_ID, manual: manualRef("effects"), order: 12,
    title: "KPE.Tools.Cast", icon: "fa-solid fa-wand-magic-sparkles",
    visible: () => can(game.user, PERM.cast),
    help: () => {
      const effect = State.current("effects");
      const atPoint = effect?.spawnAt === "point";
      const caster = selectedTokens()[0]?.name ?? null;
      const n = game.user.targets?.size ?? 0;
      const status = castPick.on ? loc("KPE.Guide.Cast.Picking")
        : [effect?.name, caster ? loc("KPE.Guide.Cast.From", {name: caster}) : loc("KPE.Guide.Cast.NoCaster"),
          atPoint ? null : loc(n === 1 ? "KPE.Guide.Cast.TargetOne" : "KPE.Guide.Cast.Targets", {count: n})].filter(Boolean).join(" · ");
      return {
        title: loc("KPE.Guide.Cast.Title"), icon: "fa-solid fa-wand-magic-sparkles",
        intro: atPoint ? loc("KPE.Guide.Cast.IntroPoint") : loc("KPE.Guide.Cast.Intro"),
        status,
        lines: [
          {how: loc("KPE.Guide.Click"), what: atPoint ? loc("KPE.Guide.Cast.ClickPoint") : loc("KPE.Guide.Cast.Click")},
          {how: loc("KPE.Guide.Cast.RightToken"), what: loc("KPE.Guide.Cast.RightTokenWhat")},
          {how: loc("KPE.Guide.Cast.PickCaster"), what: loc("KPE.Guide.Cast.PickCasterWhat")},
          {how: loc("KPE.Common.Undo"), what: loc("KPE.Guide.Cast.Undo")}
        ],
        actions: [
          {label: castPick.on ? loc("KPE.Guide.Cast.StopPicking") : loc("KPE.Guide.Cast.PickCaster"), icon: "fa-solid fa-user-check", primary: castPick.on,
            hint: loc("KPE.Guide.Cast.PickCasterHint"), run: () => {
              castPick.on = !castPick.on;
            }},
          {label: loc("KPE.Guide.Cast.ClearTargets"), icon: "fa-solid fa-bullseye", disabled: !n, run: () => canvas.tokens?.setTargets?.([], {mode: "replace"})},
          chooseIn(loc("KPE.Guide.Cast.Choose"), "library", "effects")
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
    name: "kpeEmitter", submodule: MODULE_ID, manual: manualRef("emitters"), order: 13,
    title: "KPE.Tools.Emitter", icon: "fa-solid fa-fire-flame-curved",
    visible: () => game.user.isGM,
    help: () => {
      const emitter = State.current("emitters");
      return {
        title: loc("KPE.Guide.Emitter.Title"), icon: "fa-solid fa-fire-flame-curved",
        intro: loc("KPE.Guide.Emitter.Intro"),
        status: emitter?.name ?? "",
        lines: [
          {how: loc("KPE.Guide.Click"), what: emitter?.oneShot ? loc("KPE.Guide.Emitter.ClickBurst") : loc("KPE.Guide.Emitter.Click")},
          {how: loc("KPE.Guide.Emitter.Right"), what: loc("KPE.Guide.Emitter.RightWhat")},
          {how: loc("KPE.Guide.Emitter.Token"), what: loc("KPE.Guide.Emitter.TokenWhat")}
        ],
        actions: [chooseIn(loc("KPE.Guide.Emitter.Choose"), "library", "emitters")],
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
    name: "kpeWallShape", submodule: MODULE_ID, manual: manualRef("walls-draw"), order: 14,
    title: "KPE.Tools.WallShape", icon: "fa-solid fa-draw-polygon",
    visible: () => game.user.isGM,
    help: () => WallShapeTool.help(),
    canvas: WallShapeTool.handlers
  });

  // Changing them
  mapTool({
    name: "kpeMold", submodule: MODULE_ID, manual: manualRef("shaping"), order: 15,
    title: "KPE.Tools.Mold", icon: "fa-solid fa-hand",
    visible: () => can(game.user, PERM.place),
    help: () => MoldTool.help(),
    canvas: MoldTool.handlers
  });
  mapTool({
    name: "kpeCollision", submodule: MODULE_ID, manual: manualRef("collision"), order: 16,
    title: "KPE.Tools.Collision", icon: "fa-solid fa-person-walking-dashed-line-arrow-right",
    visible: () => can(game.user, PERM.place),
    help: () => CollisionTool.help(),
    canvas: CollisionTool.handlers
  });
  kfp.registerTool({
    name: "kpeClear", submodule: MODULE_ID, manual: manualRef("scene"), order: 19, button: true,
    title: "KPE.Tools.Clear", icon: "fa-solid fa-broom",
    visible: () => game.user.isGM,
    help: () => ({intro: loc("KPE.Guide.Clear.Intro")}),
    onChange: () => api().clearScene({confirm: true})
  });
}

