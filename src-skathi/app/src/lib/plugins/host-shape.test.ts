import { expect, it } from 'vitest';

import { grantsOf } from './grants';
import { recordOf, type HostInfo } from './host-shape';
import { readManifest } from './manifest';
import { pluginDescription, pluginName, reasonWords, sectionTitle } from './words';

const info = (over: Partial<HostInfo> = {}): HostInfo => ({
  id: 'org.example.shelf', name: 'Shelf', version: '1.0.0', api: 1, author: 'An author', description: 'Films', hosts: ['media.example.org'], userHosts: true,
  permissions: [{ name: 'net', reason: 'why.net', optional: false, granted: true }, { name: 'secrets', optional: true, granted: false }],
  sections: [{ id: 'home', title: 'Films', search: true }], settings: true, glyph: 'M0 0h4',
  labels: { ru: { name: 'Полка', description: null, sections: { home: 'Фильмы' }, reasons: { 'why.net': 'Списки фильмов' } } },
  hash: 'h', enabled: true, approved: true, origins: ['http://192.168.1.20:8096'], level: 'vm', source: { kind: 'file', name: 'shelf.fpplugin' }, error: null, ...over,
});

it('reads the host’s record as the page’s, its words and what the viewer withholds with it', () => {
  const record = recordOf(info());
  expect(readManifest(record.manifest).id).toBe('org.example.shelf');
  expect(record).toMatchObject({ on: true, approved: true, refused: ['secrets'], from: 'shelf.fpplugin' });
  expect([pluginName(record, 'ru'), pluginDescription(record, 'ru'), sectionTitle(record, 'ru', 'home'), reasonWords(record, 'ru', 'why.net')]).toEqual(['Полка', 'Films', 'Фильмы', 'Списки фильмов']);
  expect([pluginName(record, 'zh'), reasonWords(record, 'zh', 'why.net')]).toEqual(['Shelf', '']);
  expect(grantsOf(record).modules).not.toContain('native:pluginapi');
});

it('says what is wrong with a folder that is no plugin, and which is a developer’s', () => {
  expect(recordOf(info({ error: 'no plugin.json', permissions: [], sections: [] })).problem).toBe('no plugin.json');
  expect(recordOf(info({ source: { kind: 'dev', path: '/work/shelf' } }))).toMatchObject({ dev: true, from: '/work/shelf' });
});
