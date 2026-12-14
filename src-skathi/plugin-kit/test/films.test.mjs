// `open` of a plugin: the film it answers with is played, and one it played itself is not played twice.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folder, start } from './run.mjs';

const films = [{ key: '1', url: 'https://films.example/1', title: 'One' }];
const plugin = (open) => folder(
  { 'src/plugin.ts': `import { definePlugin, player } from '@frameplayer/plugin';\nimport Main from './Main.svelte';\nexport default definePlugin({ sections: Main, open: ${open} });`, 'src/Main.svelte': '<fp-text>hi</fp-text>' },
  { permissions: [{ name: 'player.open' }] },
);

test('the film that open answers with is played, with the key it was asked for', async () => {
  const played = [];
  const { plugin: p } = await start(plugin(`async ({ key }) => ({ key, url: 'https://films.example/' + key, title: 'One' })`), { host: { open: async (film) => void played.push(film) } });
  await p.fpOpen({ key: '1', resume: null });
  assert.deepEqual(played, films);
});

test('one that plays it itself and answers nothing is not asked twice', async () => {
  const played = [];
  const { plugin: p } = await start(plugin(`async ({ key }) => { await player.open({ key, url: 'https://films.example/' + key, title: 'One' }); }`), { host: { open: async (film) => void played.push(film) } });
  await p.fpOpen({ key: '1', resume: null });
  assert.deepEqual(played, films);
});
