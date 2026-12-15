// The catalog's index as the site publishes it (/plugins/index.json) and the player reads it
// (src-skathi/src/plugins/index.rs): every entry, by id, without the fields that are only the
// catalog's own bookkeeping. Pure, with no imports, because the site's build bundles it.

/** Fields of an entry that stay in the repository. */
const LOCAL = new Set(['$schema', 'listing']);

/**
 * The index's text. `sequence` only ever grows (the player refuses one lower than the last it took);
 * `generated` is an ISO time, for people.
 */
export function indexOf(entries, sequence, generated) {
  const plugins = [...entries]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((entry) => Object.fromEntries(Object.entries(entry).filter(([k]) => !LOCAL.has(k))));
  return `${JSON.stringify({ format: 1, sequence, generated, plugins }, null, 1)}\n`;
}
