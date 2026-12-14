/**
 * The plugin system as the page runs it, with the host, the isolator and the drawing pretended:
 * what a plugin is given, what it may do and when, and what is left of it once it is off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const opened: string[] = [];
const blanked: [string[], string][] = [];
const said: unknown[][] = [];
vi.mock('$lib/player.svelte', async (orig) => ({ ...(await orig<typeof import('$lib/player.svelte')>()), loadFiles: vi.fn(async (paths: string[]) => void opened.push(...paths)) }));
vi.mock('$lib/osd.svelte', async (orig) => ({ ...(await orig<typeof import('$lib/osd.svelte')>()), showOsd: vi.fn((...args: unknown[]) => void said.push(args)) }));
vi.mock('$host/dialogs', async (orig) => ({ ...(await orig<typeof import('$host/dialogs')>()), open: vi.fn(async () => '/packages/shelf.fpplugin') }));
const raised: { title: string }[] = [];
vi.mock('$lib/catalog.svelte', async (orig) => ({ ...(await orig<typeof import('$lib/catalog.svelte')>()), openNamedTitle: vi.fn(async (named: { title: string }) => void raised.push(named)) }));

import { beforeQuit } from '$lib/before-quit';
import { catalog } from '$lib/catalog.svelte';
import { ownRecordOf, persistPosition } from '$lib/history.svelte';
import { player } from '$lib/player.svelte';

import { FakeIsolator, type FakeIsolate, type FakePlugin } from './fake-isolator';
import { pluginLog } from './log';
import { initPluginPlayback, pluginFileLoaded, pluginPropertyChanged } from './playback.svelte';
import { answerPluginAsk, forgetGestures, initPlugins, installPluginFromFile, manager, noteGesture, pluginById, plugins, refreshPlugins, removePlugin, revokePluginOrigin, setPluginEnabled, setPluginLevel, setPluginPermission } from './runtime.svelte';
import { connectPlugins, type PluginHost, type SurfaceOptions } from './seam';
import { closePluginSection, initPluginSection, openPluginSection, parkPluginSection, pluginSection, unparkPluginSection, unwindPluginSection } from './section.svelte';
import { openPluginRef, optionsFor, pluginSourceOf } from './sources';
import { initPluginSurfaces } from './surfaces.svelte';
import type { Manifest, PluginRecord } from './types';

const ID = 'org.example.shelf';
const FILM = 'https://media.example.org/films/1.mkv?key=s3cret';

const manifest = (over: Partial<Manifest> = {}): Manifest => ({
  id: ID, name: 'Shelf', version: '1.0.0', api: 1, hosts: ['media.example.org'], userHosts: true,
  permissions: [{ name: 'net' }, { name: 'player.open' }, { name: 'playback' }, { name: 'toast' }, { name: 'catalog.open' }],
  sections: [{ id: 'home', title: 'Films', search: true }], ...over,
});
const record = (over: Partial<PluginRecord> = {}): PluginRecord => ({
  manifest: manifest(), locales: { ru: { 'manifest.name': 'Полка' } }, hash: 'h1', approved: true, on: true, level: 'vm', origins: [], ...over,
});

let disk: PluginRecord[];
let next: PluginRecord;
let cookie: string | null;
let isolator: FakeIsolator;
let views: { options: SurfaceOptions; applied: unknown[]; destroyed: boolean }[];
const find = (id: string) => disk.find((r) => r.manifest.id === id) as PluginRecord;

const host: PluginHost = {
  list: async () => structuredClone(disk),
  inspect: async () => ({ manifest: next.manifest, locales: next.locales, hash: next.hash }),
  install: async (_, hash) => {
    if (hash !== next.hash) throw new Error('not the package that was looked at');
    const old = find(ID);
    disk = disk.filter((r) => r !== old).concat({ ...next, on: false, approved: false, origins: old?.origins ?? [] });
    return structuredClone(find(ID));
  },
  setEnabled: async (id, on) => {
    Object.assign(find(id), { on, ...(on ? { approved: true } : {}) });
    return structuredClone(find(id));
  },
  remove: async (id) => void (disk = disk.filter((r) => r.manifest.id !== id)),
  source: async (id) => ({ code: 'code', locales: find(id).locales, hash: find(id).hash }),
  grantOrigin: async (id, origin) => [...(find(id).origins = [...new Set([...find(id).origins, origin])])],
  revokeOrigin: async (id, origin) => [...(find(id).origins = find(id).origins.filter((o) => o !== origin))],
  setLevel: async (id, level) => void (find(id).level = level),
  setPermission: async () => {},
  cookieHeader: async () => cookie,
  pictures: async (id) => `http://127.0.0.1:9/p/${id}/`,
  filmProxy: async () => 'http://fp:ticket@127.0.0.1:9',
  refusals: async () => [],
  blankLog: async (values, url) => void blanked.push([values, url]),
  devFolder: async () => structuredClone(next),
};

type Player = Record<string, (...args: unknown[]) => Promise<unknown>>;
const playerOf = (isolate: FakeIsolate) => isolate.options.expose.player as unknown as Player;
const now = () => isolator.alive[0] as FakeIsolate;
const callsOf = (isolate: FakeIsolate, name: string) => isolate.calls.filter(([n]) => n === name).map(([, args]) => args[0] as Record<string, unknown>);
const settle = () => vi.advanceTimersByTimeAsync(0);
const guest = (over: FakePlugin = {}): FakePlugin => ({ fpStart: () => ({ playback: true }), fpMount: () => undefined, fpUnmount: () => undefined, fpOpen: () => undefined, fpPlayback: () => undefined, ...over });

vi.stubGlobal('document', { createElement: () => ({ className: '', replaceChildren() {}, remove() {} }) });
connectPlugins({
  host,
  isolator: { create: (o) => isolator.create(o), supports: () => isolator.supports() },
  mountSurface: (_, __, options) => {
    const view = { options, applied: [] as unknown[], destroyed: false };
    views.push(view);
    return { apply: (b) => void view.applied.push(b), destroy: () => void (view.destroyed = true) };
  },
});
initPluginSurfaces();
initPluginPlayback();
try {
  initPluginSection();
} catch {
  // It registers its calls first; its `$effect`s have no component here.
}

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  opened.length = said.length = raised.length = 0;
  views = [];
  cookie = null;
  isolator = new FakeIsolator(() => guest());
  disk = [record()];
  next = record({ hash: 'h2', manifest: manifest({ version: '2.0.0' }) });
  initPlugins();
  await settle();
});

afterEach(async () => {
  answerPluginAsk(false);
  player.filePath = '';
  player.filename = null;
  pluginPropertyChanged('filename');
  closePluginSection();
  await manager.stopAll();
  forgetGestures();
  vi.useRealTimers();
});

/** The film as mpv has it: opened, with its place and its length. */
function playing(url: string, at: number, length: number) {
  player.filePath = url;
  player.filename = 'film';
  player.duration = length;
  pluginFileLoaded();
  player.timePos = at;
  pluginPropertyChanged('time-pos');
}

describe('a plugin’s section', () => {
  it('starts the plugin when it is opened, mounts it, and lets it go when it is closed', async () => {
    expect(isolator.made).toHaveLength(0);
    openPluginSection(ID, 'home');
    await settle();
    expect(isolator.alive).toHaveLength(1);
    const surface = pluginSection.open?.surface.n;
    expect(now().calls.find(([n]) => n === 'fpMount')?.[1]).toEqual([surface, { kind: 'section', id: 'home' }]);
    closePluginSection();
    await settle();
    expect(now().calls.at(-1)).toEqual(['fpUnmount', [surface]]);
    expect(views[0].destroyed).toBe(true);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(isolator.alive).toHaveLength(0);
  });

  it('draws what comes for it, and nothing that comes for another surface', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const n = pluginSection.open?.surface.n as number;
    now().send({ t: 'ops', s: n + 1, b: new ArrayBuffer(1) });
    now().send({ t: 'ops', s: 'x', b: new ArrayBuffer(1) });
    now().send(null);
    expect(views[0].applied).toHaveLength(0);
    now().send({ t: 'ops', s: n, b: new ArrayBuffer(1) });
    now().send({ t: 'title', s: n, title: 'A‮page' });
    expect(views[0].applied).toHaveLength(1);
    expect(pluginSection.shown?.drawn).toBe(true);
    expect(pluginSection.shown?.title).toBe('A page');
  });

  it('is drawn again in its place after a crash', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const surface = pluginSection.open?.surface;
    now().finish({ reason: 'crashed' });
    await settle();
    expect(isolator.made).toHaveLength(2);
    expect(pluginSection.open?.surface).toBe(surface);
    expect(now().calls.some(([n, args]) => n === 'fpMount' && args[0] === surface?.n)).toBe(true);
  });

  it('says what the plugin failed with when it cannot be mounted', async () => {
    isolator.plugin = () => guest({ fpMount: () => Promise.reject(new Error('no such page')) });
    openPluginSection(ID, 'home');
    await settle();
    expect(pluginSection.shown?.error).toBe('no such page');
    expect(isolator.alive).toHaveLength(1);
  });

  it('shows pictures only from where the plugin may reach', async () => {
    openPluginSection(ID, 'home');
    await settle();
    expect(views[0].options.allowedImage('https://media.example.org/p.jpg')).toBe(true);
    expect(views[0].options.allowedImage('https://tracker.example.net/p.gif')).toBe(false);
  });

  it('is put aside as it is for its film, and comes back', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const surface = pluginSection.open?.surface;
    parkPluginSection();
    expect(pluginSection.open).toBeNull();
    expect(views[0].destroyed).toBe(false);
    unparkPluginSection();
    expect(pluginSection.open?.surface).toBe(surface);
    expect(unwindPluginSection()).toBe(true);
    expect(pluginSection.open).toBeNull();
    expect(views[0].destroyed).toBe(true);
  });
});

describe('switching a plugin off', () => {
  it('ends it at once, whatever it was doing, and refuses what it still asks', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const isolate = now();
    const call = playerOf(isolate);
    const off = setPluginEnabled(pluginById(ID) as PluginRecord, false);
    expect(manager.live(ID)).toBeNull();
    expect(plugins.active).toHaveLength(0);
    await expect(call.open({ key: '1', url: FILM })).rejects.toThrow('off');
    await off;
    expect(isolate.dead).toBe(true);
    expect(opened).toEqual([]);
  });

  it('holds for a film being opened at that moment', async () => {
    openPluginSection(ID, 'home');
    await settle();
    host.cookieHeader = () => new Promise((resolve) => setTimeout(() => resolve(null), 50));
    const film = playerOf(now()).open({ key: '1', url: FILM });
    film.catch(() => {});
    await settle();
    void setPluginEnabled(pluginById(ID) as PluginRecord, false);
    await vi.advanceTimersByTimeAsync(60);
    await expect(film).rejects.toThrow('off');
    expect(opened).toEqual([]);
    host.cookieHeader = async () => cookie;
  });

  it('is undone on the page when the host could not', async () => {
    const was = host.setEnabled;
    host.setEnabled = () => Promise.reject(new Error('the disk is full'));
    await setPluginEnabled(pluginById(ID) as PluginRecord, false);
    host.setEnabled = was;
    expect(plugins.error).toBe('the disk is full');
    expect(plugins.active).toHaveLength(1);
  });

  it('ends one the host no longer lists', async () => {
    openPluginSection(ID, 'home');
    await settle();
    disk = [];
    await refreshPlugins();
    await settle();
    expect(isolator.alive).toHaveLength(0);
  });
});

describe('installing', () => {
  it('asks first, and leaves everything as it is on a no', async () => {
    const work = installPluginFromFile();
    await settle();
    expect(plugins.ask?.kind).toBe('install');
    answerPluginAsk(false);
    await work;
    expect(pluginById(ID)?.manifest.version).toBe('1.0.0');
  });

  it('updates a running plugin: the old code is gone before the new starts, and it stays on', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const old = now();
    const work = installPluginFromFile();
    await settle();
    expect(old.dead).toBe(false);
    answerPluginAsk(true);
    await work;
    await settle();
    expect(old.dead).toBe(true);
    expect(pluginById(ID)).toMatchObject({ on: true, approved: true, hash: 'h2' });
    expect(isolator.alive).toHaveLength(1);
    expect(now().calls.some(([n]) => n === 'fpMount')).toBe(true);
  });

  it('lists a package it cannot read as one that cannot run', async () => {
    disk = [record({ manifest: { ...manifest(), hosts: ['*'] } })];
    await refreshPlugins();
    expect(pluginById(ID)?.problem).toContain('not a host name');
    expect(plugins.active).toHaveLength(0);
    openPluginSection(ID, 'home');
    await settle();
    expect(isolator.made).toHaveLength(0);
  });

  it('removes the plugin with what the player kept of its films', async () => {
    noteGesture(ID);
    await manager.ensure(ID);
    await playerOf(now()).open({ key: '1', url: FILM, title: 'A film' });
    playing(FILM, 500, 3600);
    persistPosition(FILM, 500, 3600);
    expect(ownRecordOf(`plugin://${ID}/_/1`)?.pos).toBe(500);
    await removePlugin(pluginById(ID) as PluginRecord);
    expect(ownRecordOf(`plugin://${ID}/_/1`)).toBeNull();
    expect(Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i) as string)).join()).not.toContain('org.example.shelf');
    expect(plugins.list).toHaveLength(0);
  });
});

describe('what a plugin may call', () => {
  it('is what it declares, and no more', async () => {
    disk = [record({ manifest: manifest({ userHosts: false, permissions: [{ name: 'net' }] }) })];
    await refreshPlugins();
    await manager.ensure(ID);
    expect(Object.keys(playerOf(now()))).toEqual(['log']);
  });

  it('loses an optional permission the viewer takes back, and starts again without it', async () => {
    disk = [record({ manifest: manifest({ permissions: [{ name: 'net' }, { name: 'toast', optional: true }] }) })];
    await refreshPlugins();
    openPluginSection(ID, 'home');
    await settle();
    expect(Object.keys(playerOf(now()))).toContain('toast');
    await setPluginPermission(pluginById(ID) as PluginRecord, 'toast', false);
    await settle();
    expect(isolator.made).toHaveLength(2);
    expect(Object.keys(playerOf(now()))).not.toContain('toast');
  });

  it('puts its films on only in the wake of a press', async () => {
    await manager.ensure(ID);
    const { open } = playerOf(now());
    await expect(open({ key: '1', url: FILM })).rejects.toThrow('press');
    noteGesture(ID);
    await vi.advanceTimersByTimeAsync(60_001);
    await expect(open({ key: '1', url: FILM })).rejects.toThrow('press');
    noteGesture(ID);
    expect(await open({ key: '1', url: FILM })).toEqual({ session: expect.any(Number) });
    expect(opened).toEqual([FILM]);
  });

  it('does not put a late film over something the viewer opened meanwhile', async () => {
    await manager.ensure(ID);
    noteGesture(ID);
    player.filePath = '/films/mine.mkv';
    pluginFileLoaded();
    await expect(playerOf(now()).open({ key: '1', url: FILM })).rejects.toThrow('press');
  });

  it('cannot open an address it may not reach, or name an mpv option', async () => {
    await manager.ensure(ID);
    noteGesture(ID);
    const { open } = playerOf(now());
    for (const url of ['https://other.example.net/1.mkv', 'file:///etc/passwd', 'http://media.example.org/1.mkv', 'memory://x']) {
      await expect(open({ key: '1', url })).rejects.toThrow();
    }
    expect(opened).toEqual([]);
    await open({ key: '1', url: FILM, title: 'a,script=/tmp/x.lua', headers: { 'X-A': 'b,log-file=/tmp/y' } });
    expect(optionsFor(FILM)).toContain('%19%a,script=/tmp/x.lua');
  });

  it('gives mpv the cookies of its own jar', async () => {
    await manager.ensure(ID);
    noteGesture(ID);
    cookie = 'sid=abc; v=2';
    await playerOf(now()).open({ key: '1', url: FILM, headers: { 'X-Token': 't' } });
    expect(optionsFor(FILM)).toContain('X-Token: t,Cookie: sid=abc; v=2');
    // mpv writes all of it to its log: blanked there once the film is open, or has failed to.
    blanked.length = 0;
    await vi.advanceTimersByTimeAsync(3000);
    expect(blanked).toHaveLength(1);
    expect(blanked[0][1]).toBe(FILM);
    expect(blanked[0][0]).toEqual(expect.arrayContaining(['http://fp:ticket@127.0.0.1:9', 'sid=abc', 'sid=abc; v=2']));
  });

  it('shows a word under its own name, one at a time', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const { toast } = playerOf(now());
    expect(await toast('Added\n‮to the list')).toBe(true);
    expect(await toast('Again')).toBe(false);
    expect(said).toEqual([['Added to the list', { sub: 'Shelf' }]]);
  });

  it('writes to its log, which is cut and cleaned', async () => {
    await manager.ensure(ID);
    await playerOf(now()).log('warn', 'a\u0007b'.padEnd(5000, 'x'));
    await playerOf(now()).log({}, { a: 1 });
    expect(pluginLog(ID)).toContain('warn: a b');
    expect(pluginLog(ID).length).toBeLessThan(1000);
  });

  it('goes no further than the host for a call named after an object’s own', async () => {
    await manager.ensure(ID);
    expect(playerOf(now()).constructor).toBe(Object);
    expect(Object.hasOwn(playerOf(now()), 'constructor')).toBe(false);
  });
});

describe('an address the viewer gives', () => {
  const HOME = 'http://192.168.1.20:8096';

  it('is asked about, and is the next isolate’s: told which one, its page drawn again', async () => {
    openPluginSection(ID, 'home');
    await settle();
    const first = now();
    const answer = playerOf(first).requestOrigin(`${HOME}/web/index.html`);
    await settle();
    expect(plugins.ask).toMatchObject({ kind: 'origin', origin: HOME });
    answerPluginAsk(true);
    await settle();
    void answer;
    expect(first.dead).toBe(true);
    expect(isolator.alive).toHaveLength(1);
    expect(now().options.net?.fetch).toContain(`${HOME}/*`);
    expect(callsOf(now(), 'fpStart')[0]).toMatchObject({ granted: HOME, origins: [HOME] });
    expect(now().calls.some(([n]) => n === 'fpMount')).toBe(true);
    expect(await playerOf(now()).requestOrigin(HOME)).toBe(true);
    expect(plugins.ask).toBeNull();
  });

  it('is not asked about without a press, nor refused silently when it can never work', async () => {
    await manager.ensure(ID);
    const { requestOrigin } = playerOf(now());
    expect(await requestOrigin(HOME)).toBe(false);
    noteGesture(ID);
    for (const name of ['http://media-box:8096', 'http://media.local', 'http://media.lan', 'http://nas.home.arpa']) {
      await expect(requestOrigin(name)).rejects.toThrow('digits');
    }
    await expect(requestOrigin('ftp://media.example.org')).rejects.toThrow();
    expect(plugins.ask).toBeNull();
  });

  it('is gone from the plugin the moment it is taken back', async () => {
    disk = [record({ origins: [HOME] })];
    await refreshPlugins();
    openPluginSection(ID, 'home');
    await settle();
    const first = now();
    await revokePluginOrigin(pluginById(ID) as PluginRecord, HOME);
    await settle();
    expect(first.dead).toBe(true);
    expect(now().options.net?.fetch).toEqual(['https://media.example.org/*']);
  });
});

it('runs at the level the viewer chose, from the next isolate on', async () => {
  openPluginSection(ID, 'home');
  await settle();
  await setPluginLevel(pluginById(ID) as PluginRecord, 'process');
  await settle();
  expect(isolator.made.map((i) => i.options.level)).toEqual(['vm', 'process']);
  expect(isolator.alive).toHaveLength(1);
});

describe('a film of a plugin’s', () => {
  const start = async (over: Record<string, unknown> = {}) => {
    await manager.ensure(ID);
    noteGesture(ID);
    await playerOf(now()).open({ key: '1', source: 's', group: 'g', url: FILM, title: 'A film', ...over });
  };
  const events = () => callsOf(now(), 'fpPlayback').map((e) => `${e.type} ${e.position}`);

  it('is reported from its start to its end, and what plays after it is not', async () => {
    await start();
    playing(FILM, 12, 100);
    player.timePos = 80;
    pluginPropertyChanged('time-pos');
    await settle();
    player.eofReached = true;
    pluginPropertyChanged('eof-reached');
    await settle();
    expect(events()).toEqual(['started 12', 'progress 80', 'ended 100']);
    expect(callsOf(now(), 'fpPlayback')[0]).toMatchObject({ key: '1', source: 's', group: 'g', duration: 100 });
    player.eofReached = false;
    playing('/films/mine.mkv', 5, 50);
    pluginPropertyChanged('pause');
    await settle();
    expect(events().at(-1)).toBe('stopped 100');
    expect(events()).toHaveLength(4);
    expect(JSON.stringify(now().calls)).not.toContain('mine');
  });

  it('keeps its plugin running while it plays', async () => {
    await start();
    playing(FILM, 12, 10_000);
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(isolator.alive).toHaveLength(1);
  });

  it('is not reported to a plugin that did not ask to know', async () => {
    disk = [record({ manifest: manifest({ permissions: [{ name: 'net' }, { name: 'player.open' }] }) })];
    await refreshPlugins();
    await start();
    playing(FILM, 12, 100);
    await settle();
    expect(events()).toEqual([]);
  });

  it('may be followed by the next within half a minute of its end', async () => {
    await start();
    playing(FILM, 12, 100);
    await vi.advanceTimersByTimeAsync(90_000);
    const { open } = playerOf(now());
    await expect(open({ key: '2', url: FILM })).rejects.toThrow('press');
    player.eofReached = true;
    pluginPropertyChanged('eof-reached');
    player.eofReached = false;
    await vi.advanceTimersByTimeAsync(20_000);
    await open({ key: '2', url: FILM });
    await expect(open({ key: '3', url: FILM })).rejects.toThrow('press');
  });

  it('is waited for when the player closes, and not for long', async () => {
    isolator.plugin = () => guest({ fpPlayback: (e: { type: string }) => (e.type === 'stopped' ? new Promise(() => {}) : undefined) });
    await start();
    playing(FILM, 12, 100);
    let quit = false;
    void beforeQuit().then(() => (quit = true));
    await vi.advanceTimersByTimeAsync(1400);
    expect(quit).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(quit).toBe(true);
    expect(events().at(-1)).toBe('stopped 12');
  });

  it('is asked for again from its card, with the place the player has', async () => {
    isolator.plugin = () => {
      const p = guest();
      p.fpOpen = (async ({ key, source, resume }: { key: string; source: string; resume: { position: number } }) => {
        expect([key, source, resume.position]).toEqual(['1', 's', 500]);
        await playerOf(now()).open({ key, source, url: `${FILM}&fresh=1` });
      }) as never;
      return p;
    };
    await start();
    persistPosition(FILM, 500, 3600);
    await manager.stopAll();
    forgetGestures();
    await openPluginRef(`plugin://${ID}/s/1`);
    expect(opened).toEqual([FILM, `${FILM}&fresh=1`]);
    expect(pluginSourceOf(`${FILM}&fresh=1`)?.start).toMatchObject({ pos: 497, resumed: true });
  });

  it('opens from its card the film the plugin answers with, and says so when there is none', async () => {
    let answer: unknown = { key: 'another', url: `${FILM}&fresh=1`, title: 'A film' };
    isolator.plugin = () => guest({ fpOpen: (() => answer) as never });
    await start();
    await manager.stopAll();
    forgetGestures();
    await openPluginRef(`plugin://${ID}/s/1`);
    expect(opened).toEqual([FILM, `${FILM}&fresh=1`]);
    expect(pluginSourceOf(`${FILM}&fresh=1`)).toMatchObject({ key: '1', source: 's', title: 'A film' });
    said.length = 0;
    answer = undefined;
    await openPluginRef(`plugin://${ID}/s/1`);
    expect(opened).toHaveLength(2);
    expect(said).toHaveLength(1);
    expect(pluginLog(ID)).toContain('opened nothing');
  });

  it('says which plugin to switch on when its card is pressed and it is off', async () => {
    disk = [record({ on: false })];
    await refreshPlugins();
    await openPluginRef(`plugin://${ID}/s/1`);
    expect(isolator.made).toHaveLength(0);
    expect(String(said[0][0])).toContain('Shelf');
  });
});

it('opens the player’s catalog from its page alone, and hears nothing of what is found', async () => {
  catalog.enabled = true;
  await manager.ensure(ID);
  noteGesture(ID);
  await expect(playerOf(now()).catalogOpen('A film')).rejects.toThrow('page');
  openPluginSection(ID, 'home');
  await settle();
  expect(await playerOf(now()).catalogOpen({ title: 'A film', year: 1950 })).toBe(true);
  expect(raised).toMatchObject([{ title: 'A film', year: 1950 }]);
});


it('keeps its own words over a change of the language', async () => {
  const before = host.source;
  host.source = async (id) => ({ code: 'code', hash: find(id).hash, locales: { en: { hi: 'Hello' }, ru: { hi: 'Привет' } } });
  const { setLocale } = await import('$lib/i18n.svelte');
  Object.assign(document, { documentElement: { setAttribute() {} } });
  try {
    isolator.plugin = () => guest({ fpLocale: () => undefined });
    await manager.ensure(ID);
    setLocale('ru');
    await settle();
    expect(now().calls.filter(([n]) => n === 'fpLocale').at(-1)?.[1]).toEqual(['ru', { hi: 'Привет' }]);
  } finally {
    host.source = before;
    setLocale('en');
  }
});

it('draws pictures from the host’s own address, never from theirs', async () => {
  await openPluginSection(ID, 'home');
  await settle();
  const at = views[0].options.pictureAt('https://media.example.org/a b.jpg?t=1');
  expect(at).toBe(`http://127.0.0.1:9/p/${ID}/https%3A%2F%2Fmedia.example.org%2Fa%20b.jpg%3Ft%3D1`);
});

it('runs a developer’s folder as it is now, its own server over plain http with it', async () => {
  const hosts = ['http://localhost:8080'];
  disk = [record({ dev: true, manifest: manifest({ hosts }) })];
  await refreshPlugins();
  expect(pluginById(ID)?.problem).toBeUndefined();
  await manager.ensure(ID);
  expect(now().options.net?.fetch).toEqual(['http://localhost:8080/*']);
  await manager.stopAll();
  Object.assign(find(ID), { hash: 'h9', manifest: manifest({ hosts, version: '1.0.1' }) });
  await manager.ensure(ID);
  expect(pluginById(ID)).toMatchObject({ hash: 'h9', manifest: { version: '1.0.1' } });
  disk = [record({ manifest: manifest({ hosts }) })];
  await refreshPlugins();
  expect(pluginById(ID)?.problem).toContain('not a host name');
});
