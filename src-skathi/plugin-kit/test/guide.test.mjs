// The guide's own plugin, as README.md prints it: it is built, and the player reads its manifest.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from '../lib/build.mjs';
import { SCHEMA } from '../generated/schema.js';
import { folder } from './run.mjs';

// A checkout on Windows has CRLF.
const guide = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const block = (language) => guide.split(`\`\`\`${language}\n`)[1].split('```')[0];

test('the plugin of the guide builds as it is printed', async () => {
  const manifest = JSON.parse(block('json'));
  // As printed, with nothing of the fixture's own put in: an author copies this file.
  const { files } = await build(folder({ 'plugin.json': block('json'), 'src/sections/films.svelte': block('svelte'), 'locales/en.json': '{"films":"Films"}' }));
  assert.ok(files['main.js'].length > 0);
  assert.deepEqual(JSON.parse(files['plugin.json'].toString()).hosts, manifest.hosts);
});

test('every tag the guide names is one the player draws', () => {
  const tags = [...guide.matchAll(/<(fp-[a-z]+(?:-[a-z]+)*)/g)].map(([, tag]) => tag);
  assert.ok(tags.length > 0);
  for (const tag of tags) assert.ok(Object.hasOwn(SCHEMA, tag), tag);
});
