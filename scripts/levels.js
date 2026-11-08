// Scene levels (Foundry v14): what is on the level being viewed. Documents on no level are on every level.

const idsOf = levels => (levels ? [...levels] : []).filter(Boolean);

/** Something on these levels can be seen from the level being viewed (its own level, or one that level can see). */
export function levelSeen(levels, scene=canvas?.scene) {
  const ids = idsOf(levels);
  const level = canvas?.level;
  if ( !ids.length || !level || (scene !== canvas.scene) ) return true;
  return ids.some(id => (id === level.id) || !!level.visibility?.levels?.has?.(id));
}

/** A wall stands on the level being viewed (to snap to it, or drop a wall style on it). */
export function onThisLevel(wall) {
  const ids = idsOf(wall?.levels);
  const id = canvas?.level?.id;
  return !ids.length || !id || ids.includes(id);
}
