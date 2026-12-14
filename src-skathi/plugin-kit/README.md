# Plugins for Frame Player 2

A plugin is a few Svelte 5 components and a `plugin.json`. It runs in an isolate with no page around it; what
it draws crosses to the player as data, and the player draws it with its own components. So a plugin has no
HTML and no styles, and looks like the player under every theme.

The kit is not published to a registry yet: the examples use it from this folder.

The kit is MIT ([LICENSE](LICENSE)): your plugin may have any licence; the player itself is GPL-3.0-or-later.
`fp-plugin build` writes the notices of what it puts into `main.js` (the kit, Svelte) at that file's end: leave them
there. `harness/` builds the player's own components, so it is GPL as they are, and is not part of the kit.

## A plugin

```
plugin.json
locales/en.json            the words, ru.json and zh.json beside it
src/plugin.ts              optional: films, playback, the settings
src/sections/<id>.svelte   one for each section, when there is no plugin.ts
```

```json
{
  "id": "example.archive", "name": "Archive", "version": "1.0.0", "api": 1,
  "hosts": ["archive.example"],
  "permissions": [{ "name": "net" }, { "name": "player.open" }],
  "sections": [{ "id": "films", "title": "Films" }]
}
```

```svelte
<script lang="ts">
  import { player, t } from '@frameplayer/plugin';
  const films = fetch('https://archive.example/films.json').then((r) => r.json());
</script>

{#await films}
  <fp-spinner />
{:then list}
  <fp-grid label={t('films')}>
    {#each list as film (film.id)}
      <fp-card title={film.title} image={film.poster}
        onpress={() => player.open({ key: film.id, url: film.url, title: film.title })} />
    {/each}
  </fp-grid>
{/await}
```

Every tag, prop and event: [REFERENCE.md](REFERENCE.md). Everything `@frameplayer/plugin` gives, with what it
promises: [types/index.d.ts](types/index.d.ts). `examples/` has two whole plugins.

## The command

| | |
|---|---|
| `fp-plugin dev` | builds into `dist/plugin` at every change; `localhost` hosts are allowed |
| `fp-plugin build` | the same, once |
| `fp-plugin validate` | says what is wrong, writes nothing |
| `fp-plugin pack` | `<id>-<version>.fpplugin`, the file a viewer installs. The same sources give the same bytes |
| `fp-plugin trace < error.txt` | an error from the player's log, in the lines of your own files |

The player writes an error as `plugin:7561:39`, a place in `main.js`. `trace` needs the `main.js.map` of the
same build, and the map is never in the package.

Types, with `tsconfig.json` being `{ "extends": "@frameplayer/plugin/tsconfig.plugin.json", "include": ["src"] }`:

```bash
npx svelte-check --compiler-warnings element_invalid_self_closing_tag:ignore
```

(Svelte takes `<fp-spinner />` for an HTML tag left open. It is not, and the build does not warn of it.)

## What of Svelte works

Each line is a test in `test/svelte-features.test.mjs`.

| Works | |
|---|---|
| Runes | `$state` (also deep, in lists and objects given to a prop), `$derived`, `$effect`, `$props`, `$bindable` |
| Blocks | `{#if}`, `{#each}` keyed or not and with `{:else}`, `{#key}`, `{#await}`, `{#snippet}`, `{@render}`, `{@const}` |
| Components | children, snippets, context, `bind:` between your own components, a component in a variable, `<svelte:element>`, `<svelte:boundary>`, a spread |
| Modules | stores, classes with `$state` fields, `.svelte.ts`, TypeScript, `onMount`, `tick` |

| Refused by the build | Instead |
|---|---|
| `bind:` on a tag, `bind:this` | `value={text} oninput={(e) => (text = e.value)}` |
| `transition:`, `in:`, `out:`, `animate:` | nothing: the player moves things itself |
| `use:`, `{@attach}` | nothing: there is no element |
| `<svelte:window>`, `<svelte:document>`, `<svelte:body>`, `<svelte:head>` | nothing: there is no page |
| `{@html}`, HTML tags | the `fp-` tags; the message names the nearest |
| `<style>`, `class`, `style` | the props of the tag: `tone`, `size`, `gap` |
| `on:press`, `onclick` | `onpress` |
| `export let` | `$props()` |
| Node's modules | `fetch`, `storage` |

What the build cannot see, a tag or a prop worked out while running, is left out by the player and counted.

Two things differ from a page:

- **A field's text belongs to the player.** The viewer's typing is never held up by the plugin. `oninput` comes
  with the newest text, so a slow handler misses the steps between, never the end. Setting `value` to something
  else (clearing it, changing its case) works.
- **An error outside a `<svelte:boundary>` while drawing ends that page**, and the player offers to start it again. An
  error in a handler is written to the log and changes nothing.

## The examples

```bash
bun install
node examples/media-server/server.mjs      # a pretend server on 127.0.0.1:47811, name and password "guest"
node bin/fp-plugin.mjs build examples/media-server
node examples/public-archive/server.mjs    # 127.0.0.1:47812
node bin/fp-plugin.mjs build --dev examples/public-archive
```

Then point the player at `examples/<name>/dist/plugin` (Settings, Plugins).

## Working on the kit

The interface is defined in `app/src/lib/plugins/ui/schema.ts`. After a change there: `bun run generate`.

```bash
bun run test                  # the kit: Svelte's features, the package, trace
node scripts/record.mjs       # the streams that the page's tests replay
```

### The harness

`harness/` (GPL-3.0-or-later, never published) is a Skathi app with nothing in it but one plugin, for measuring the two sides without the player. It
borrows the page's packages and public folder by two links that are not tracked:

```bash
cd harness && ln -s ../../app/node_modules node_modules && ln -s ../../app/public public
node_modules/.bin/sk build . --no-sign
```

It shows nothing by itself. A test driver calls `__H__.run(folder, level, target, locale)` in it, `folder` being an
`http://localhost` address of a built plugin and `level` `vm` or `process`; `__H__` also counts the
batches, the errors and the calls the plugin made. Use `sk build`, not `sk dev`: the dev server does not apply the styles of
components outside the app's folder.
