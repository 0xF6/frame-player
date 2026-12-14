/**
 * What the viewer is asked to agree to: the lines of the consent sheet, made from the manifest.
 *
 * **The words are the player's.** A plugin gives the facts (which hosts, which permissions) and one
 * line of its own reason for each, shown as the author's and never in place of what the permission
 * means. The lines are ordered by what they cost: what could be used against the viewer first, what
 * costs nothing folded under the rest.
 *
 * Pure: it names keys of the dictionaries and gives no text.
 */
import { has } from './manifest';
import type { Manifest, Permission } from './types';

export type Tier = 'high' | 'sensitive' | 'ordinary' | 'info';
export type Group = 'network' | 'data' | 'player';

/** The line's own name, by which two versions are compared; each has `plugin.perm_<id>` and, under it, `plugin.perm_<id>_hint`. */
export type LineId =
  | 'hosts'
  | 'hosts_wide'
  | 'user_hosts'
  | 'secrets'
  | 'playback'
  | 'open'
  | 'catalog'
  | 'storage'
  | 'synced'
  | 'toast'
  | 'sections'
  | 'image';

export interface ConsentLine {
  id: LineId;
  tier: Tier;
  group: Group;
  /** Addresses the line is about, shown as they are. */
  hosts: string[];
  /** The plugin's own reason, a key of its locales. */
  reason: string | null;
}

/** From this many hosts on, "which servers" is no longer something a viewer can weigh. */
const MANY_HOSTS = 12;

const reasonOf = (manifest: Manifest, name: Permission): string | null => manifest.permissions.find((p) => p.name === name)?.reason ?? null;

const ORDER: Record<Tier, number> = { high: 0, sensitive: 1, ordinary: 2, info: 3 };

export function consentLines(manifest: Manifest): ConsentLine[] {
  const lines: ConsentLine[] = [];
  const add = (id: LineId, tier: Tier, group: Group, name: Permission | null, hosts: string[] = []) =>
    lines.push({ id, tier, group, hosts, reason: name ? reasonOf(manifest, name) : null });

  const wide = manifest.hosts.filter((h) => h.startsWith('*.'));
  const single = manifest.hosts.filter((h) => !h.startsWith('*.'));
  if (wide.length) add('hosts_wide', 'high', 'network', 'net', wide);
  if (single.length) add('hosts', single.length > MANY_HOSTS ? 'high' : 'ordinary', 'network', 'net', single);
  if (manifest.userHosts) add('user_hosts', 'sensitive', 'network', 'net');
  if (has(manifest, 'secrets')) add('secrets', 'sensitive', 'data', 'secrets');
  if (has(manifest, 'playback')) add('playback', 'sensitive', 'data', 'playback');
  if (has(manifest, 'player.open')) add('open', 'ordinary', 'player', 'player.open');
  if (has(manifest, 'catalog.open')) add('catalog', 'ordinary', 'player', 'catalog.open');
  if (has(manifest, 'storage')) add('storage', 'info', 'data', 'storage');
  if (has(manifest, 'storage.synced')) add('synced', 'info', 'data', 'storage.synced');
  if (manifest.sections?.length) add('sections', 'info', 'player', null);
  if (has(manifest, 'toast')) add('toast', 'info', 'player', 'toast');
  if (has(manifest, 'image')) add('image', 'info', 'player', 'image');
  return lines.sort((a, b) => ORDER[a.tier] - ORDER[b.tier]);
}

/** Whether it reaches no server at all. */
export const offline = (manifest: Manifest): boolean => manifest.hosts.length === 0 && !manifest.userHosts;

export interface ConsentChange {
  /** Asked for the first time, or wider than it was; `hosts` are the new ones alone. */
  added: ConsentLine[];
  /** No longer asked for; `hosts` are the ones gone. */
  removed: ConsentLine[];
  /** As it was. */
  same: ConsentLine[];
}

/** What an update asks for against what the viewer agreed to. */
export function consentChange(was: Manifest, now: Manifest): ConsentChange {
  const before = new Map(consentLines(was).map((l) => [l.id, l]));
  const after = consentLines(now);
  const added: ConsentLine[] = [];
  const removed: ConsentLine[] = [];
  const same: ConsentLine[] = [];
  for (const line of after) {
    const old = before.get(line.id);
    before.delete(line.id);
    if (!old) {
      added.push(line);
      continue;
    }
    const fresh = line.hosts.filter((h) => !covered(was.hosts, h));
    const gone = old.hosts.filter((h) => !covered(now.hosts, h));
    if (fresh.length) added.push({ ...line, hosts: fresh });
    if (gone.length) removed.push({ ...old, hosts: gone });
    if (!line.hosts.length || line.hosts.some((h) => !fresh.includes(h))) same.push({ ...line, hosts: line.hosts.filter((h) => !fresh.includes(h)) });
  }
  // A list that became a wildcard (or back) is one line gone and another come; what the other still
  // covers is neither gained nor lost.
  for (const old of before.values()) {
    const gone = old.hosts.filter((h) => !covered(now.hosts, h));
    if (!old.hosts.length || gone.length) removed.push({ ...old, hosts: gone });
  }
  return { added: added.map((l) => (l.hosts.length ? { ...l, hosts: l.hosts.filter((h) => !covered(was.hosts, h)) } : l)).filter((l) => l.hosts.length || !isHosts(l)), removed, same };
}

const isHosts = (line: ConsentLine): boolean => line.id === 'hosts' || line.id === 'hosts_wide';

/** Whether a list of hosts already allows this one. */
export function covered(hosts: readonly string[], host: string): boolean {
  if (hosts.includes(host)) return true;
  const bare = host.startsWith('*.') ? host.slice(2) : host;
  // `*.cdn.example.com` is inside `*.example.com`, and so is `cdn.example.com`; `example.com` is not.
  return hosts.some((h) => h.startsWith('*.') && bare.endsWith(h.slice(1)));
}

const letters = ([name, version]: [string, string]): string => name.replace(version, '').replace(/[^\p{L}]/gu, '').toLowerCase();

/**
 * Whether two files are named as two versions of one: everything but the version, the digits (a browser's
 * "(1)") and the signs between them is the same. Each version of a plugin comes in a file of another name,
 * which is not "from another place".
 */
export const sameFile = (a: [string, string], b: [string, string]): boolean => letters(a) === letters(b);
