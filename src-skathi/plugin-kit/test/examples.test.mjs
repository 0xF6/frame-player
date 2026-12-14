// The examples against their own servers: they are what authors copy.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { start as archive } from '../examples/public-archive/server.mjs';
import { start as media } from '../examples/media-server/server.mjs';
import { start } from './run.mjs';

const example = (name) => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const net = globalThis.fetch;
const servers = [];
after(() => {
  globalThis.fetch = net;
  for (const server of servers) server.close().closeAllConnections();
});
/** The server, on a port of its own, at the address the plugin knows. `meet(path)` may hold a request or refuse it. */
async function serving(make, origin, meet = () => {}) {
  const server = await make(0);
  servers.push(server);
  globalThis.fetch = async (url, init) => {
    const { pathname, search } = new URL(url);
    assert.equal(new URL(url).origin, origin);
    await meet(pathname + search, init);
    return net(`http://127.0.0.1:${server.address().port}${pathname}${search}`, init);
  };
}
async function until(what) {
  for (let i = 0; i < 400; i++) {
    if (what()) return;
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.fail(`never: ${what}`);
}
const held = () => {
  let go;
  let fail;
  const wait = new Promise((resolve, reject) => ([go, fail] = [resolve, reject]));
  return { wait, go, fail };
};

const ARCHIVE = 'http://localhost:47812';
const inArchive = (meet) => serving(archive, ARCHIVE, meet).then(() => start(example('public-archive')));
const pick = (s, tag, value) => {
  s.find(tag).owned.edit(value);
  s.deliver();
};
const grid = (s) => s.find('fp-grid');
const count = (s) => grid(s)?.kids.filter((k) => k.tag === 'fp-card').length;

test('the archive: a new search is a new grid, the next page is not', async () => {
  const s = (await inArchive()).mount(1, { kind: 'section', id: 'archive' });
  await until(() => count(s) === 60);
  const first = grid(s).id;
  s.fire(grid(s), 'end');
  await until(() => count(s) === 120);
  assert.equal(grid(s).id, first);
  pick(s, 'fp-select', 'Drama');
  await until(() => count(s) === 60);
  assert.notEqual(grid(s).id, first);
});

test('the archive: a search that fails after a newer one has answered says nothing', async () => {
  const old = held();
  const s = (await inArchive((path) => (path.includes('q=old') ? old.wait : undefined))).mount(1, { kind: 'section', id: 'archive' });
  await until(() => count(s) === 60);
  let asked = false;
  const meet = globalThis.fetch;
  globalThis.fetch = (url, init) => ((asked ||= url.includes('q=old')), meet(url, init));
  pick(s, 'fp-input', 'old');
  await until(() => asked);
  pick(s, 'fp-input', 'river');
  await until(() => count(s) > 0 && grid(s).kids.every((k) => /river/i.test(k.props.title)));
  old.fail(new Error('late'));
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(s.find('fp-message'), null);
});

test('the archive: a list that did not come is not an empty one, and is asked for again', async () => {
  let down = true;
  const s = (await inArchive((path) => {
    if (path === '/list' && down) throw new Error('down');
  })).mount(1, { kind: 'section', id: 'archive' });
  pick(s, 'fp-tabs', 'list');
  await until(() => s.find('fp-message')?.props.kind === 'error');
  down = false;
  s.fire(s.find('fp-button'), 'press');
  await until(() => s.find('fp-message')?.props.title === 'list_empty');
});

test('the archive: a film of the history is opened by its key', async () => {
  const { plugin } = await inArchive();
  const film = await plugin.fpOpen({ key: 'f3', resume: null });
  assert.equal(film.key, 'f3');
  assert.equal(film.url, `${ARCHIVE}/stream/f3.mp4`);
  assert.ok(film.title);
});

const HOME = 'http://192.168.1.10:47811';
/** The media server's plugin with its stores in `kept`, and `requestOrigin` as given. */
async function atHome({ kept = {}, secrets = {}, origins = [HOME], requestOrigin = async () => true, meet } = {}) {
  await serving(media, HOME, meet);
  const native = {
    storeAll: async () => ({ ...kept }),
    storeSet: async (_, key, value) => void (kept[key] = value),
    storeRemove: async (_, key) => void delete kept[key],
    secretGet: async (key) => secrets[key] ?? null,
    secretSet: async (key, value) => void (secrets[key] = value),
    secretRemove: async (key) => void delete secrets[key],
  };
  return { ...(await start(example('media-server'), { native, init: { origins }, host: { requestOrigin } })), kept, secrets };
}
async function signedIn(options) {
  const p = await atHome({ kept: { address: JSON.stringify(HOME) }, ...options });
  const s = p.mount(1, { kind: 'section', id: 'library' });
  s.fire(s.find('fp-form'), 'submit', { values: { name: 'guest', password: 'guest' } });
  await until(() => s.find('fp-shelf', (n) => n.kids.length > 0));
  return p;
}

test('the media server: a film is its server’s, and an episode goes on from its own place', async () => {
  const { plugin } = await signedIn();
  const film = await plugin.fpOpen({ key: 's2-1-2', source: 'attic', resume: null });
  assert.deepEqual([film.source, film.group, film.resume.position], ['attic', 's2', 600]);
  assert.match(film.title, /: the series, 2$/);
  assert.equal(await plugin.fpOpen({ key: 's2-1-2', source: 'another', resume: null }), undefined);
});

test('the media server hears where a film was left, and of nobody else’s film', async () => {
  const told = [];
  const { plugin } = await signedIn({ meet: (path, init) => void (path === '/api/progress' && told.push(JSON.parse(init.body))) });
  const event = { type: 'stopped', key: 'f3', source: 'attic', position: 1700 };
  await plugin.fpPlayback(event);
  await plugin.fpPlayback({ ...event, source: 'another' });
  await plugin.fpPlayback({ ...event, position: 0 });
  assert.deepEqual(told, [{ id: 'f3', position: 1700 }]);
});

test('the media server: an address that cannot be is said at the field and not kept', async () => {
  const p = await atHome({ requestOrigin: async () => Promise.reject(new Error('a name of a home network')) });
  const s = p.mount(1, { kind: 'section', id: 'library' });
  for (const address of ['http://[bad', 'http://media.local']) {
    s.fire(s.find('fp-form'), 'submit', { values: { address } });
    await until(() => s.find('fp-input').props.error === 'signin.address_wrong');
    assert.deepEqual(p.kept, {});
  }
});

test('the media server: the token of one server is not shown to another', async () => {
  const sent = [];
  const p = await atHome({ kept: { address: '"http://192.168.1.20:47811"' }, secrets: { token: 'old' }, meet: (path, init) => void sent.push(init.headers.authorization) });
  const s = p.mount(1, { kind: 'section', id: 'library' });
  s.fire(s.find('fp-form'), 'submit', { values: { address: HOME } });
  await until(() => s.find('fp-input')?.props.name === 'name');
  assert.ok(!sent.includes('Bearer old'));
  assert.deepEqual(p.secrets, {});
});
