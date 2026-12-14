// `fp-plugin trace`: a place in main.js is found again in the file it was written in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from '../lib/build.mjs';
import { trace } from '../lib/trace.mjs';
import { folder } from './run.mjs';

test('a stack from the player names the author’s own line', async () => {
  const built = await build(folder({
    'src/Section.svelte': `<script>
  import { broken } from './broken';
</script>
<fp-button label="x" onpress={() => broken(null)} />`,
    'src/broken.ts': `// one\n// two\nexport function broken(x: any): string {\n  return x.nothing.marker;\n}\n`,
  }));
  const code = String(built.files['main.js']);
  const lines = code.split('\n');
  const row = lines.findIndex((l) => l.includes('.nothing.marker'));
  const said = trace(`TypeError: no\n    at broken (plugin:${row + 1}:${lines[row].indexOf('x.nothing') + 1})\n    at native`, String(built.map));
  assert.match(said, /at broken \(.*src\/broken\.ts:4:\d+\)/);
  assert.match(said, /at native$/);
  assert.equal(trace('plugin:9999999:1', String(built.map)), 'plugin:9999999:1');
});
