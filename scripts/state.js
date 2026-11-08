// What the user is working with right now: the selected particle, emitter and effect (shared by the studio and
// the map tools), including unsaved edits handed to a tool.

import {HUB_ID} from "./const.js";
import {Library} from "./library.js";

/** The active map tool's guide names what it uses: redraw it. */
const refreshGuide = () => game.modules?.get(HUB_ID)?.api?.guide?.refresh?.();

const DEFAULTS = {particles: "builtin-arcane-orb", emitters: "builtin-magic-dust", effects: "builtin-magic-missile"};

export const State = {
  selected: {particles: null, emitters: null, effects: null},

  /** Edited (possibly unsaved) items handed to a map tool. */
  drafts: {particles: null, emitters: null, effects: null},

  select(tab, id) {
    this.selected[tab] = id;
    this.drafts[tab] = null;
    refreshGuide();
  },

  useDraft(tab, item) {
    this.drafts[tab] = item ? foundry.utils.deepClone(item) : null;
    refreshGuide();
  },

  /**
   * The studio's unsaved edits, as they are now, while it holds them (open, or closed for map work): set by the studio.
   * @type {((tab: string) => object|null)|null}
   */
  live: null,

  /** Forget unsaved edits (the window was closed for good). */
  dropDrafts() {
    for ( const tab of Object.keys(this.drafts) ) this.drafts[tab] = null;
    this.live = null;
    refreshGuide();
  },

  /** The item a tool should use for a tab: the studio's unsaved edits of it, else the saved item. */
  current(tab) {
    return this.live?.(tab) ?? this.drafts[tab] ?? Library.get(tab, this.selected[tab]) ?? Library.get(tab, DEFAULTS[tab]);
  }
};
