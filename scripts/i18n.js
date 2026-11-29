// Translations: every text the module shows lives in lang/<language>.json under KPE.*.

/**
 * A text in the user's language: Foundry's localize, or format when there is data to fill in ({name}, {count}…).
 * @param {string} key       A key in lang/en.json ("KPE.Info.Saved")
 * @param {object} [data]    Values for its {placeholders}
 */
export function loc(key, data) {
  const i18n = globalThis.game?.i18n;
  if ( !i18n ) return key;
  return data ? i18n.format(key, data) : i18n.localize(key);
}

/**
 * Make the texts of a table of labels translate when they are read: each string value that is a key ("KPE.…"),
 * at any depth, becomes a getter returning its text. Built once at load (before the translations are), read later.
 * @template T
 * @param {T} table
 * @returns {T}   The same table
 */
export function localized(table) {
  if ( !table || (typeof table !== "object") ) return table;
  for ( const k of Object.keys(table) ) {
    const v = table[k];
    if ( (typeof v === "string") && v.startsWith("KPE.") ) {
      Object.defineProperty(table, k, {get: () => loc(v), enumerable: true, configurable: true,
        // (Writing it replaces the getter with the value written)
        set: value => Object.defineProperty(table, k, {value, writable: true, enumerable: true, configurable: true})});
    }
    else if ( v && (typeof v === "object") ) localized(v);
  }
  return table;
}
