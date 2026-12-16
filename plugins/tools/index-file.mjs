// The catalog's index as the site publishes it (/plugins/index.json) and the player reads it
// (src-skathi/src/plugins/index.rs): every entry, by id, without the fields that are only the
// catalog's own bookkeeping. Pure, with no imports, because the site's build bundles it.

/**
 * Names the site publishes in `/plugins/` beside the plugins' pages (`/plugins/<id>`): an entry with one
 * of them as its id would have its page shadowed by the index, its signature or the pictures' folder.
 */
export const RESERVED_IDS = ['index', 'index.json', 'index.json.sig', 'avatars'];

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

/**
 * The index's `sequence`: the committer time, in seconds, of the revision it was built from (`git log -1
 * --format=%ct`), so it follows the order revisions reached the site's branch and not the order builds
 * ran. A re-run of an older revision's build then signs an index the players that took a later one
 * refuse, rather than one that puts a withdrawn entry back. Without git (a local build, never signed)
 * it is the build's time; in CI that is an error, since a deploy is never signed with a build's time.
 */
export function sequenceOf(commitTime, { ci, now }) {
  const seconds = Number(String(commitTime ?? '').trim());
  if (commitTime != null && Number.isSafeInteger(seconds) && seconds > 0) return seconds;
  if (ci) throw new Error("the catalog's index needs the commit's time, and git did not give it");
  return Math.floor(now / 1000);
}
