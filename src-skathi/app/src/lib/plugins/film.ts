/**
 * What a plugin may say about the film it opens, checked, and written as mpv's options for that one
 * file.
 *
 * A plugin never names an mpv option. It gives an address, headers, a title, a place to start and a
 * choice of tracks; `readOpen` checks each, and `loadOptions` writes the few options those become.
 * Every value is written in mpv's length-prefixed form (`%n%…`), where nothing inside a value is
 * syntax, so a title or a header cannot end its option and begin another: mpv has options that
 * write files and run scripts, and none of them is reachable from here.
 *
 * Pure.
 */
import { mayReach, type Access } from './origin';
import { referable, type TrackChoice } from './sources';
import type { ServiceRecord } from './resume-decision';

export interface OpenRequest {
  key: string;
  source: string;
  group: string;
  url: string;
  title: string;
  headers: Record<string, string>;
  startAt: number | null;
  resume: ServiceRecord | null;
  audio: TrackChoice | null;
  subtitle: TrackChoice | null;
}

const MAX_URL = 4000;
const MAX_HEADERS = 16;
const MAX_HEADER = 4000;
const MAX_NAME = 200;
/** The connection's own, and the ones mpv writes itself to read a file in parts. */
const REFUSED = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'upgrade', 'range', 'te', 'trailer', 'keep-alive', 'expect', 'icy-metadata']);

const fail = (what: string): never => {
  throw new Error(`player.open: ${what}`);
};

export const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Controls, line breaks, what turns the direction of a line, and what is not seen at all (a tag, a zero-width space). The joiners of emoji and of Persian stay. */
const UNSEEN = /[\p{Cc}\p{Zl}\p{Zp}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/** One line of text as the player shows it: no control or direction-changing characters, cut to `max`. */
export function cleanLine(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // Cut before the replacements (a megabyte of text is not walked), and again after, by whole characters.
  const text = v.slice(0, max * 4).replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, max).join('').replace(/\p{Cs}/gu, '');
}

function name(v: unknown, what: string): string {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > MAX_NAME || /\p{Cc}/u.test(v) || !referable(v)) return fail(`${what} is up to ${MAX_NAME} characters of text`);
  return v;
}

const seconds = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, 1e7) : null);

function track(v: unknown, none: boolean): TrackChoice | null {
  if (v === false) return none ? false : null;
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 && v <= 999 ? v : null;
  const o = asObject(v);
  const lang = cleanLine(o.lang, 35);
  const title = cleanLine(o.title, 200);
  return lang || title ? { ...(lang ? { lang } : {}), ...(title ? { title } : {}) } : null;
}

/** A plugin's `player.open`, checked against what it may reach. Throws the reason in words. */
export function readOpen(args: unknown, access: Access, fallbackTitle: string): OpenRequest {
  const a = asObject(args);
  const key = name(a.key, 'the key') || fail('the film needs a key');
  const source = name(a.source, 'the source');
  const group = name(a.group, 'the group');
  const url = typeof a.url === 'string' && a.url.length <= MAX_URL ? a.url.trim() : fail('the film needs an address');
  if (!mayReach(access, url)) fail('the film is not at an address this plugin may reach');
  const headers: Record<string, string> = {};
  const given = Object.entries(asObject(a.headers));
  if (given.length > MAX_HEADERS) fail(`no more than ${MAX_HEADERS} headers`);
  const seen = new Set<string>();
  for (const [header, value] of given) {
    const low = header.toLowerCase();
    if (!/^[A-Za-z0-9-]{1,64}$/.test(header) || REFUSED.has(low) || low.startsWith('proxy-') || seen.has(low)) fail(`the header ${cleanLine(header, 64)} cannot be set`);
    if (typeof value !== 'string' || value.length > MAX_HEADER || /[\p{Cc}]|\\$/u.test(value)) fail(`the header ${header} has a value a header cannot carry`);
    seen.add(low);
    headers[header] = value as string;
  }
  const r = asObject(a.resume);
  const position = seconds(r.position);
  const updatedAt = typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt > 0 ? r.updatedAt : null;
  return {
    key,
    source,
    group,
    // As the parser writes it, which is how mpv's own report of the path has to match.
    url: new URL(url).href,
    title: cleanLine(a.title, 300) || fallbackTitle,
    headers,
    startAt: seconds(a.startAt),
    resume: position === null ? null : { position, updatedAt },
    audio: track(a.audio, false),
    subtitle: track(a.subtitle, true),
  };
}

/**
 * The addresses besides its own that a film may be sent on to: what the plugin declared by name, and
 * what the viewer granted. The names under a wildcard are not known before they are asked for.
 */
export function addressesOf(access: Access): string[] {
  const declared = access.hosts.filter((host) => !host.includes('*')).map((host) => (host.startsWith('http://') ? host : `https://${host}`));
  return [...declared, ...access.origins].map((origin) => `${origin}/`);
}

const utf8 = new TextEncoder();

/** A value in mpv's length-prefixed form: `%` its length in bytes `%` the value, taken as it is. */
export function quoted(value: string): string {
  return `%${utf8.encode(value).length}%${value}`;
}

/**
 * Headers as one value of mpv's `http-header-fields`: a list parted by `,`, where `\,` is a comma of a value.
 * A backslash anywhere else is itself and is not doubled; one at a value's end would take the separator with
 * it and cannot be written, so `readOpen` refuses it.
 */
export function headerList(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([header, value]) => listed(`${header}: ${value}`))
    .join(',');
}

const listed = (value: string): string => value.replace(/,/g, '\\,');

/** A header's value in each way mpv writes it to its log: as sent, as the option has it, and that inside the quotes of a command's argument. */
export function loggedForms(value: string): string[] {
  return [value, listed(value), JSON.stringify(listed(value)).slice(1, -1)];
}

/** What FFmpeg may open for a plugin's film: the network's own, and a key or a segment written in the playlist itself. */
const PROTOCOLS = 'http,https,httpproxy,tcp,tls,crypto,data';

/**
 * mpv's options for the one file, as `loadfile`'s fourth argument takes them (`name=value,…`).
 *
 * `ytdl=no`: the address is the film itself, and a failure to open it must not hand the address,
 * key and all, to yt-dlp to try as a web page.
 *
 * `proxy` is the host's (`plugins::gate`): the check of the address in `readOpen` says nothing of
 * where a redirect leads or what a playlist of segments names, and there every request is asked of
 * the plugin's record. `demuxer=lavf` keeps the answer a film: mpv's own readers take a text for a list
 * of other files (`#EXTM3U`, `.cue`, an edit list), each of which would be opened as the viewer's, without
 * any of these options. FFmpeg reads a Matroska file as well as mpv does.
 *
 * `cookies` is the host's too (`film_cookies`), an address mpv reads its `cookies-file` from: each with
 * its own host and path, where a `Cookie` among the headers would go along to wherever a redirect leads.
 * The plugin's own headers do go along, to every address it may reach.
 *
 * What the viewer's mpv.conf sends with every request is not this plugin's to have: the headers and the
 * options of FFmpeg's reader (which may hold headers, and win over ours) are always undone, and so is the
 * switch of the cookies. No headers is `-clr`: the list written empty is one empty header, and its blank
 * line ends the request before `Proxy-Authorization`, so the gate refuses the film. Their `referrer` is
 * undone where the file is opened (`loadFiles`), and only when there is one: written empty it is sent as
 * an empty header.
 *
 * The place to start is not here: the player sets it
 * for every file the same way (`prepareResume`), knob and all. A track asked for by words is found
 * once mpv has read the file (`tracks.svelte.ts`).
 */
export function loadOptions(request: OpenRequest, proxy: string, cookies: string | null): string {
  const headers = headerList(request.headers);
  const options: [string, string][] = [
    ['force-media-title', request.title],
    ['ytdl', 'no'],
    ['http-proxy', proxy],
    ['demuxer', 'lavf'],
    ['demuxer-lavf-o', `protocol_whitelist=${quoted(PROTOCOLS)}`],
    ['tls-verify', 'yes'],
    ['stream-lavf-o', ''],
    headers ? ['http-header-fields', headers] : ['http-header-fields-clr', ''],
    ['cookies', cookies ? 'yes' : 'no'],
  ];
  if (cookies) options.push(['cookies-file', cookies]);
  if (typeof request.audio === 'number') options.push(['aid', String(request.audio)]);
  if (request.subtitle === false) options.push(['sid', 'no']);
  else if (typeof request.subtitle === 'number') options.push(['sid', String(request.subtitle)]);
  return options.map(([option, value]) => `${option}=${quoted(value)}`).join(',');
}
