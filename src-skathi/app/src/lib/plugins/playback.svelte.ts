/**
 * A plugin's film in the player: opening it, and telling the plugin what it does.
 *
 * `open` is how a plugin plays something: it is checked (`film.ts`), given its place to begin
 * (`resume-decision.ts`), noted as that plugin's (`sources.ts`) and then opened by the player's own
 * verb, like a link the viewer gave. From then on the plugin that opened it is told when it starts,
 * where it is every few seconds and after a jump, when it is paused and resumed, and when it ends or
 * is left, with the place it was left at.
 *
 * **A plugin hears about its own films and no others**, and only one that declares `playback`. The
 * events go to the plugin named in the film's record, for a file that is in the record; what else
 * the viewer watches never reaches a plugin, by name, by position or by the fact of it.
 *
 * **A plugin opens a film only in the wake of the viewer's press** in its interface or on its film's
 * card, or to follow a film of its own that has just ended; never by itself over what is watched.
 */
import { onBeforeQuit } from '$lib/before-quit';
import { ownRecordOf } from '$lib/history.svelte';
import { locale, t } from '$lib/i18n.svelte';
import { opening } from '$lib/open.svelte';
import { showOsd } from '$lib/osd.svelte';
import { loadFiles, player } from '$lib/player.svelte';

import { asObject, loadOptions, readOpen, withCookies } from './film';
import { accessOf, may } from './grants';
import { logLine } from './log';
import { decideStart } from './resume-decision';
import { forgetGestures, manager, mayRun, noteGesture, pluginById, pressedLately, setCall } from './runtime.svelte';
import { leaveForAnotherFilm, parkPluginSection } from './section.svelte';
import { seam } from './seam';
import { addPluginSource, carriedSecrets, noteCarried, parsePluginRef, pluginRef, pluginSourceOf, setPluginOpener, type PluginSource } from './sources';
import type { PluginRecord } from './types';
import { pluginName } from './words';

/** How often the plugin is told where its film is while it plays. */
const PROGRESS_MS = 10_000;
/** A position this far from where playback would have got by itself is a jump, told at once. */
const JUMP_S = 5;
/** After its film ended, a plugin may open the next for this long without a new press. */
const FOLLOW_MS = 30_000;
/** How long leaving the player waits for a plugin to pass the film's last position on. */
const LAST_WORD_MS = 1500;
/** How long "started" waits for mpv to say where the film is and how long it is. */
const START_WAIT_MS = 3000;

export type PlaybackEvent = 'started' | 'progress' | 'paused' | 'resumed' | 'ended' | 'stopped';

/** The plugin's film mpv is playing now. */
let playing: PluginSource | null = null;
/** Where it was when mpv last said: the place a stop is told with (mpv's own is gone by then). */
let position = 0;
let duration = 0;
let told = 0;
let ended = false;
/** The film is loaded and its plugin has not been told yet: it is told once mpv says where it is and how long. */
let starting = false;
let startTimer: ReturnType<typeof setTimeout> | undefined;
/** mpv has said where the starting film is. */
let seen = false;
/** A report of the place under way: the next is not sent on top of it. */
let reporting = false;
/** When a film of this plugin's last ended, by plugin. */
const endedAt = new Map<string, number>();
let opened = 0;

/** Tells the film's plugin. One that went idle or fell is not started again for it: it is held while its film plays. */
function send(source: PluginSource, type: PlaybackEvent, ms?: number): Promise<void> {
  const record = pluginById(source.plugin);
  const session = manager.live(source.plugin);
  if (!record || !mayRun(record) || !may(record, 'playback') || !session || session.has.playback === false) return Promise.resolve();
  const event = {
    type,
    session: source.session,
    key: source.key,
    ...(source.source ? { source: source.source } : {}),
    ...(source.group ? { group: source.group } : {}),
    position,
    duration,
    paused: player.paused,
  };
  return session.call('fpPlayback', [event], ms).then(
    () => {},
    (e) => logLine(source.plugin, 'warn', `${type} was not taken: ${e instanceof Error ? e.message : String(e)}`),
  );
}

function tell(type: PlaybackEvent): void {
  if (!playing) return;
  if (type === 'progress') {
    if (reporting) return;
    reporting = true;
  }
  told = performance.now();
  const sent = send(playing, type);
  if (type === 'progress') void sent.finally(() => (reporting = false));
}

/** How long after it was asked for a film is open or has failed: what mpv wrote of it on the way is blanked then. */
const OPENED_MS = 3000;

/** mpv writes to its log every option and every address it opens, this film's token with them. */
const blankLog = (source: PluginSource): Promise<void> =>
  Promise.resolve(seam.host?.blankLog(carriedSecrets(), source.url)).catch((e) => console.warn('[plugins] mpv\'s log was not blanked:', e));

/** The film is no longer mpv's: its plugin is told where it was left, and waited for a moment. */
async function leave(): Promise<void> {
  const source = playing;
  if (!source) return;
  // Left before it was said to have started: said now, so that the plugin never hears of an end without a beginning.
  sayStarted();
  playing = null;
  // The log first: leaving the player waits for both, and the log's own answer is a moment's.
  await Promise.all([blankLog(source), send(source, 'stopped', LAST_WORD_MS)]);
  manager.release(source.plugin, 'film');
}

/** A file opened in mpv (`file-loaded`, from the bridge). */
export function pluginFileLoaded(): void {
  const source = pluginSourceOf(player.filePath);
  if (playing && playing !== source) void leave();
  if (!source) {
    // Something else plays now (a file dropped over a plugin's section, a link).
    if (player.filePath) {
      leaveForAnotherFilm();
      // The viewer went on to something else: a plugin still asking its server for what was pressed
      // before does not put its film over this one.
      endedAt.clear();
      forgetGestures();
    }
    return;
  }
  if (playing !== source) manager.hold(source.plugin, 'film');
  playing = source;
  ended = false;
  position = 0;
  duration = player.duration;
  // "Started" is said with the place it starts at, which mpv reports a moment after the file is
  // loaded (a film resumed mid-way is at 0 until then), and with its length when mpv has one.
  starting = true;
  seen = false;
  clearTimeout(startTimer);
  startTimer = setTimeout(sayStarted, START_WAIT_MS);
}

function sayStarted(): void {
  if (!starting) return;
  starting = false;
  clearTimeout(startTimer);
  tell('started');
}

/** A property of mpv's changed (from the bridge, after the mirrors). */
export function pluginPropertyChanged(name: string): void {
  if (name === 'filename' && player.filename === null) {
    void leave();
    return;
  }
  if (!playing) return;
  switch (name) {
    case 'path':
      if (pluginSourceOf(player.filePath) !== playing) void leave();
      break;
    case 'duration':
      if (player.duration > 0) duration = player.duration;
      if (starting && seen && duration > 0) sayStarted();
      break;
    case 'time-pos': {
      const now = player.timePos;
      // mpv says 0 between files and while one opens: not a place in the film.
      if (now <= 0 && position > 0) break;
      const jumped = Math.abs(now - position) > JUMP_S;
      position = now;
      if (starting) {
        seen = true;
        if (duration > 0) sayStarted();
        break;
      }
      if (jumped || performance.now() - told >= PROGRESS_MS) tell('progress');
      break;
    }
    case 'pause':
      if (!starting) tell(player.paused ? 'paused' : 'resumed');
      break;
    case 'eof-reached':
      if (player.eofReached && !ended) {
        ended = true;
        if (duration > 0) position = duration;
        endedAt.set(playing.plugin, Date.now());
        sayStarted();
        tell('ended');
      } else if (!player.eofReached) {
        ended = false;
      }
      break;
  }
}

const followsItsOwn = (id: string): boolean => {
  const at = endedAt.get(id);
  return at !== undefined && Date.now() - at <= FOLLOW_MS;
};

const allowed = (id: string): boolean => pressedLately(id) || followsItsOwn(id);

/** `player.open` of a plugin's: checked, given its beginning, and handed to the player. */
async function open(plugin: PluginRecord, args: unknown): Promise<{ session: number }> {
  const id = plugin.manifest.id;
  const name = pluginName(plugin, locale());
  const request = readOpen(args, accessOf(plugin), name);
  if (!allowed(id)) throw new Error('player.open: a film is opened by the viewer’s press, not by the plugin itself');
  // Its own session with its server, for mpv, which has none. Without one the film may still open.
  const cookie = await Promise.resolve(seam.host?.cookieHeader(id, request.url)).catch(() => null);
  // Without it nothing is opened: the film would be fetched from wherever its server says.
  const proxy = await seam.host?.filmProxy(id);
  if (!proxy) throw new Error('player.open: this build cannot play it');
  const now = pluginById(id);
  // Switched off while the jar was read.
  if (!now || !mayRun(now) || !may(now, 'player.open')) throw new Error('player.open: the plugin is off');
  const headers = withCookies(request.headers, cookie);
  noteCarried([proxy, ...Object.values(headers), ...(cookie ? cookie.split('; ') : [])]);
  const film = { plugin: id, source: request.source, key: request.key };
  const source: PluginSource = {
    ...film,
    group: request.group,
    url: request.url,
    title: request.title,
    session: ++opened,
    options: loadOptions(request, headers, proxy),
    start: decideStart(request, ownRecordOf(pluginRef(film)), Date.now()),
    audio: request.audio,
    subtitle: request.subtitle,
  };
  addPluginSource(source);
  // A film's end is followed once.
  endedAt.delete(id);
  // The section steps aside for the film, and is come back to when the film is left.
  parkPluginSection();
  setTimeout(() => void blankLog(source), OPENED_MS);
  await loadFiles([request.url]);
  return { session: source.session };
}

/**
 * A card of "continue watching" or "recently watched" that is a plugin's film: the plugin is asked
 * to play its key again (`fpOpen`), and answers with the film, at an address that is good today. The
 * answer is opened by the same rules as a `player.open` of its own, which it may have called instead.
 * The press on the card is the viewer's gesture. A plugin that is off is not started for it: the card
 * says to switch it on.
 */
async function openFilm(ref: string): Promise<void> {
  const film = parsePluginRef(ref);
  const plugin = film ? pluginById(film.plugin) : undefined;
  if (!film || !plugin) {
    showOsd(t('plugin.card_gone'));
    return;
  }
  const name = pluginName(plugin, locale());
  if (!mayRun(plugin)) {
    showOsd(t('plugin.card_off', { name }));
    return;
  }
  noteGesture(film.plugin);
  // Said before it starts: the plugin asks its server before anything reaches mpv.
  opening.busy = true;
  const before = opened;
  try {
    const session = await manager.ensure(film.plugin);
    const own = ownRecordOf(ref);
    // The start of it took its time: the press still counts from where the plugin hears of it.
    noteGesture(film.plugin);
    const answered = await session.call('fpOpen', [
      {
        key: film.key,
        ...(film.source ? { source: film.source } : {}),
        resume: own ? { position: own.done ? 0 : own.pos, updatedAt: own.ts, finished: own.done === true } : null,
      },
    ]);
    const answer = asObject(answered);
    if (opened !== before) return;
    if (!answer.url) throw new Error('the plugin opened nothing');
    // The card is of this film, whatever the plugin calls the one it answers with.
    await open(pluginById(film.plugin) ?? plugin, { ...answer, key: film.key, source: film.source });
  } catch (e) {
    logLine(film.plugin, 'error', `its film did not open from a card: ${e instanceof Error ? e.message : String(e)}`);
    showOsd(t('plugin.card_failed', { name }));
  } finally {
    // Nothing reached mpv (the plugin refused, or failed): the busy state is this open's to take down.
    if (opened === before) opening.busy = false;
  }
}

/** The plugins' films: opened, and reported on. Call once, at start. */
export function initPluginPlayback(): void {
  setPluginOpener(openFilm);
  // The player is closing: the film's last position reaches its plugin before the window goes.
  onBeforeQuit(leave);
  setCall('open', open);
}
