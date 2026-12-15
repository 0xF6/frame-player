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
  "hosts": ["archive.example.com"],
  "permissions": [{ "name": "net" }, { "name": "player.open" }],
  "sections": [{ "id": "films", "title": "Films" }]
}
```

```svelte
<script lang="ts">
  import { player, t } from '@frameplayer/plugin';
  const films = fetch('https://archive.example.com/films.json').then((r) => r.json());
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

`hosts` are public names, `*.` before one for what is under it; a name under `.example`, `.local` and the like is
refused, as `http://` is outside `fp-plugin dev`. The manifest above and this component are built by `test/guide.test.mjs`.

A film played this way stands in the viewer's history, and is played again from there only by `open` of `src/plugin.ts`
(below): `examples/public-archive` has the two side by side.

Every tag, prop and event: [REFERENCE.md](REFERENCE.md). Everything `@frameplayer/plugin` gives, with what it
promises: [types/index.d.ts](types/index.d.ts). `examples/` has two whole plugins.

## What the player does with it

- **The network.** `fetch` reaches the manifest's `hosts` and the addresses the viewer allowed (`requestOrigin`, with
  `"userHosts": true`), redirects included. A plugin that may reach nothing has no `fetch` at all: look at `app.origins` before
  you call a server of the viewer's, they can take the address back in the settings. A server at home is reached by its
  digits (`http://192.168.1.20:8420`); a *name* that leads to a private address does not resolve.
- **Every answer is read or let go of**: `await answer.body?.cancel()` when its status was enough. The ones left unread are
  kept and count against the plugin's memory.
- **Pictures** are fetched by the player, from the same addresses, with the cookies of the plugin's own `fetch` and with no
  header of yours: a key goes into the query or a cookie. PNG, JPEG, GIF, WebP, AVIF; no SVG; up to 8 MiB, 8192 px a side and
  33 megapixels.
- **A film** plays from an address the plugin may reach, and so does everything its playlist names. `headers` go with
  each request. A value cannot end in a backslash, nor hold a control character.
- **The address of a film is never kept.** The history has `key` and `source`; when the viewer chooses the film there, `open`
  is called and the film it *returns* is played. It may return nothing, and the player says the film could not be opened.
- **An optional permission starts off**, and the viewer may take it back at any time. Until they allow it, a call of `storage`,
  `secrets`, `toast`, `player` or `catalog` is a rejected promise and everything else of the plugin works: catch it. Without
  `net` there is no `fetch`. `image` cannot be optional: without it `skathi:image` is not there to import.
- **Stopped for silence.** Code that runs for 2 seconds without a pause, more than 3000 messages in a second, or
  calls left unanswered for 30 seconds three times in a row end the plugin; what it drew says why. It is also stopped
  after five minutes without anything on screen or playing: keep what must last in `storage`.

The settings have the plugin's log, with what was refused and why.

## The command

| | |
|---|---|
| `fp-plugin dev` | builds into `dist/plugin` at every change of `plugin.json`, `locales/`, `src/` or what that imports from elsewhere, which the player takes when the plugin is next switched on or the player starts; `localhost` hosts are allowed |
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
  else (clearing it, changing its case) works. Do it in the handler itself. After an `await` the viewer may have typed on,
  and the player cannot tell a late answer from a new one: keep `e.value` at once, and set the answer only when the
  text is still the one you asked about.
- **An error outside a `<svelte:boundary>` while drawing ends that page**, and the player offers to start it again. An
  error in a handler is written to the log and changes nothing.

## Publishing

A release of a plugin is a tag in its repository and the package as an asset of that release, made by `fp-plugin pack`
from the tagged commit and nothing else: the same sources give the same bytes, and that is what lets anyone check that
the package is the source. `pack` prints the hash of the package's files, `sha256:<64 hex digits>`; the player shows the
same hash on its consent sheet. Keep a lockfile beside `package.json` when the plugin has dependencies.

A viewer installs a package three ways:

- **The file.** Double-click a `.fpplugin`, drop it on the player, or Settings → Plugins → Install a plugin.
- **A link** with its hash, for a page of your own:
  `frameplayer2://plugin/install?url=<https address of the .fpplugin>&hash=sha256:<hex>` (both values URL-encoded).
  The link only asks: the player downloads nothing until the viewer agrees, then only over HTTPS, at most 16 MiB, from
  public addresses, and installs nothing whose files do not have that hash. The sheet says the plugin was not reviewed.
- **The catalog**, at frameplayer.app/plugins, whose button is `frameplayer2://plugin/install?catalog=<id>`.

Every way refuses a version lower than the one installed (the viewer removes the plugin to go back), a link refuses to
replace a plugin running from a developer's folder, and every installed plugin starts switched off.

## The catalog

The catalog lists plugins a person has reviewed, each pinned to one release by its hash. What may be listed, and the
steps, are in [plugins/README.md](../../plugins/README.md) at the root of the repository; in short: an issue "List a
plugin" first, and once a maintainer approves it, a pull request that adds `plugins/<id>.json` and names the issue as
`Listing: #<number>`. A check downloads your package, rebuilds it from the tagged commit with this kit and compares the
hashes, and a person reads the code.

The catalog's link shows your plugin's card before anything is downloaded: its name and description (in every language
of `locales/`, through `manifest.name` and `manifest.description`), `author` and `glyph` from `plugin.json`, the
category, and your GitHub picture. They are read from the package into the entry by
`node plugins/tools/check.mjs --fill plugins/<id>.json`, and the check holds the entry to them.

**A new version is listed by hand.** Make the release as above, change the entry's `package`, `tag` and `commit`, run
`check.mjs --fill` for the rest, and open a pull request from one of the logins under its `maintainers`. Nothing opens that pull request for you, on purpose: every update is read by a person
before viewers get it. Until it is merged, the catalog installs the version listed now.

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
