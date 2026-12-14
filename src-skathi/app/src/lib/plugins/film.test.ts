import { describe, expect, it } from 'vitest';

import { cleanLine, headerList, loadOptions, quoted, readOpen, withCookies } from './film';

const access = { hosts: ['media.example.com'], origins: ['http://192.168.1.20:8420'] };
const open = (over: Record<string, unknown> = {}) => readOpen({ key: 'k', url: 'https://media.example.com/a.mkv', title: 'A film', ...over }, access, 'Plugin');

describe('a film a plugin opens', () => {
  it('is read field by field, and the rest is dropped', () => {
    const r = open({ source: 'home', group: 'season-1', startAt: 12.5, audio: 2, subtitle: false, options: 'script=x', vo: 'null' });
    expect(r).toEqual({
      key: 'k', source: 'home', group: 'season-1', url: 'https://media.example.com/a.mkv', title: 'A film', headers: {},
      startAt: 12.5, resume: null, audio: 2, subtitle: false,
    });
    expect(open({ title: ' \n ' }).title).toBe('Plugin');
  });

  it.each([
    ['no key', { key: '' }],
    ['a key that is not text', { key: 7 }],
    ['a key of half a character', { key: 'a\uD800' }],
    ['a long key', { key: 'k'.repeat(201) }],
    ['a long source', { source: 's'.repeat(201) }],
    ['a group that is an object', { group: {} }],
    ['no address', { url: undefined }],
    ['another server', { url: 'https://other.example.com/a.mkv' }],
    ['http where https was granted', { url: 'http://media.example.com/a.mkv' }],
    ['a file', { url: 'file:///etc/hosts' }],
    ['an mpv protocol', { url: 'edl://!no_clip;/etc/hosts' }],
    ['a user in the address', { url: 'https://u:p@media.example.com/a.mkv' }],
    ['a header of the connection', { headers: { Host: 'x' } }],
    ['a header for a proxy', { headers: { 'Proxy-Authorization': 'x' } }],
    ['a header twice', { headers: { Accept: 'a', accept: 'b' } }],
    ['a header with a line end', { headers: { A: 'x\r\nB: y' } }],
    ['a header’s name with one', { headers: { 'A\r\nB': 'y' } }],
    ['a header that is a number', { headers: { A: 1 } }],
    ['seventeen headers', { headers: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`H${i}`, 'x'])) }],
  ])('is refused with %s', (_, over) => {
    expect(() => open(over)).toThrow(/player\.open/);
  });

  it('reads a place only when it is one', () => {
    for (const bad of [-1, NaN, Infinity, '5', null]) expect(open({ startAt: bad }).startAt, String(bad)).toBeNull();
    expect(open({ startAt: 0 }).startAt).toBe(0);
    expect(open({ resume: { position: 60 } }).resume).toEqual({ position: 60, updatedAt: null });
    expect(open({ resume: { position: 60, updatedAt: 5 } }).resume).toEqual({ position: 60, updatedAt: 5 });
    expect(open({ resume: { position: 60, updatedAt: '2030' } }).resume).toEqual({ position: 60, updatedAt: null });
    expect(open({ resume: { updatedAt: 5 } }).resume).toBeNull();
  });

  it('takes a track by its place or by words', () => {
    expect(open({ audio: { lang: 'de', title: 'Main' }, subtitle: { lang: 'en' } })).toMatchObject({ audio: { lang: 'de', title: 'Main' }, subtitle: { lang: 'en' } });
    for (const bad of [0, -1, 1.5, 'no', {}, true, 1000]) expect(open({ audio: bad, subtitle: bad }), String(bad)).toMatchObject({ audio: null, subtitle: null });
    // A film without sound is not something a plugin chooses.
    expect(open({ audio: false }).audio).toBeNull();
  });
});

describe('mpv’s options for it', () => {
  const PROXY = 'http://fp:t@127.0.0.1:4000';
  /** Through the host's gate, read by FFmpeg's demuxers alone, and only over the network. */
  const GATED = 'http-proxy=%26%http://fp:t@127.0.0.1:4000,demuxer=%4%lavf,demuxer-lavf-o=%63%protocol_whitelist=%40%http,https,httpproxy,tcp,tls,crypto,data,tls-verify=%3%yes';

  it('carry every value as a value', () => {
    const title = 'x",script=/tmp/a.lua,%3%abc';
    const r = open({ title, audio: 2, subtitle: 3 });
    expect(loadOptions(r, { 'X-Token': 'a,b\\c' }, PROXY)).toBe(
      `force-media-title=%${title.length}%${title},ytdl=%2%no,${GATED},http-header-fields=%15%X-Token: a\\,b\\c,aid=%1%2,sid=%1%3`,
    );
    expect(quoted('é')).toBe('%2%é');
  });

  it('say nothing about a track named by words, nor about where to start', () => {
    const options = loadOptions(open({ startAt: 60, audio: { lang: 'de' } }), {}, PROXY);
    expect(options).toBe(`force-media-title=%6%A film,ytdl=%2%no,${GATED}`);
    expect(loadOptions(open({ subtitle: false }), {}, PROXY)).toContain('sid=%2%no');
  });

  it('carry the plugin’s cookies, unless it set them itself', () => {
    expect(withCookies({ A: 'b' }, 'sid=1')).toEqual({ A: 'b', Cookie: 'sid=1' });
    expect(withCookies({ cookie: 'own' }, 'sid=1')).toEqual({ cookie: 'own' });
    expect(withCookies({}, '')).toEqual({});
    expect(withCookies({}, 'a\r\nB: c')).toEqual({});
    expect(headerList({ A: '1', B: '2' })).toBe('A: 1,B: 2');
  });
});

describe('a line of somebody else’s text', () => {
  it('is one line, without characters that reorder it, cut by whole characters', () => {
    expect(cleanLine('a\u202eb\r\n\tc', 10)).toBe('a b c');
    expect(cleanLine('😀😀😀', 2)).toBe('😀😀');
    expect(cleanLine('a\uD83D', 5)).toBe('a');
    expect(cleanLine('\u200f\u202eenO\u202c', 9)).toBe('enO');
    expect(cleanLine('\u200b\u2060\ufeff\u{e0041}', 9)).toBe('');
    expect(cleanLine('👩‍👧', 9)).toBe('👩‍👧');
    expect(cleanLine({}, 5)).toBe('');
  });
});
