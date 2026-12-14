// The package: what goes in, that it is the same bytes each time, and what is refused.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build, BuildError, pack } from '../lib/build.mjs';
import { folder } from './run.mjs';

const Section = { 'src/Section.svelte': '<fp-text>hi</fp-text>' };
const refused = async (files, manifest, pattern) => {
  await assert.rejects(build(folder(files, manifest)), (e) => e instanceof BuildError && pattern.test(String(e.message)));
};

test('two builds of the same sources in two folders are the same bytes', async () => {
  const files = { ...Section, 'locales/ru.json': '{"a":"б"}', 'locales/en.json': '{"a":"b"}' };
  const sums = [];
  for (let i = 0; i < 2; i++) {
    const dir = folder(files);
    const { name, bytes } = pack(await build(dir));
    assert.equal(name, 'test-plugin-1.0.0.fpplugin');
    sums.push(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(sums[0], sums[1]);
});

test('a manifest that is not right is refused with what is wrong', async () => {
  await refused(Section, { id: 'Bad Id' }, /id/);
  await refused(Section, { api: 2 }, /api/);
  await refused(Section, { hosts: ['http://films.example'] }, /hosts/);
  await refused(Section, { hosts: ['*'] }, /hosts/);
  await refused(Section, { permissions: [{ name: 'everything' }] }, /everything/);
  await refused(Section, { sections: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, title: id })) }, /sections/);
});

test('the script carries the notices of the kit and of Svelte, and the kit ships its own', async () => {
  const { files } = await build(folder(Section));
  const text = files['main.js'].toString();
  const end = text.slice(text.lastIndexOf('/*!'));
  for (const notice of ['Copyright (c) 2026 the Frame Player authors', 'Svelte Contributors', 'The above copyright notice and this permission notice']) assert.ok(end.includes(notice), notice);
  assert.equal(end.split('*/').length, 2);
  const kit = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(kit.license, 'MIT');
  assert.ok(kit.files.includes('LICENSE') && !kit.files.includes('harness'));
});
