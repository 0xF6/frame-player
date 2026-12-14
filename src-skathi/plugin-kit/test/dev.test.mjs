// `fp-plugin dev`: what is made or replaced while it runs is built too.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { folder } from './run.mjs';

async function until(what) {
  for (let i = 0; i < 2400; i++) {
    if (what()) return;
    await new Promise((done) => setTimeout(done, 25));
  }
  assert.fail(`never: ${what}`);
}

test('dev takes a new locales folder, a manifest replaced more than once, and one that was no object', async () => {
  const dir = folder({ 'src/Section.svelte': '<fp-text>hi</fp-text>' });
  const at = (...parts) => join(dir, ...parts);
  const built = (...parts) => (existsSync(at('dist', 'plugin', ...parts)) ? readFileSync(at('dist', 'plugin', ...parts), 'utf8') : '');
  const manifest = JSON.parse(readFileSync(at('plugin.json'), 'utf8'));
  const replace = (value) => {
    writeFileSync(at('plugin.json.new'), JSON.stringify(value));
    renameSync(at('plugin.json.new'), at('plugin.json'));
  };
  let said = '';
  const dev = spawn(process.execPath, [fileURLToPath(new URL('../bin/fp-plugin.mjs', import.meta.url)), 'dev', dir]);
  for (const from of [dev.stdout, dev.stderr]) from.on('data', (data) => (said += data));
  try {
    await until(() => said.includes('watching'));
    mkdirSync(at('locales'));
    writeFileSync(at('locales', 'en.json'), '{"a":"one"}');
    await until(() => built('locales', 'en.json').includes('one'));
    writeFileSync(at('locales', 'en.json'), '{"a":"two"}');
    await until(() => built('locales', 'en.json').includes('two'));
    for (const version of ['1.0.1', '1.0.2']) {
      replace({ ...manifest, version });
      await until(() => built('plugin.json').includes(version));
    }
    replace(null);
    await until(() => said.includes('plugin.json is not an object'));
    replace({ ...manifest, version: '1.0.3' });
    await until(() => built('plugin.json').includes('1.0.3'));
  } finally {
    dev.kill();
  }
});
