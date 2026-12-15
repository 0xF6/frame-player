---
paths:
  - "src-skathi/src/plugins/**"
  - "src-skathi/src/plugins_module.rs"
  - "src-skathi/app/src/host/plugins.ts"
  - "src-skathi/app/src/host/isolator.ts"
  - "src-skathi/app/src/lib/plugins/**"
  - "src-skathi/app/src/lib/components/plugins/**"
  - "src-skathi/app/src/lib/components/PluginAskDialog.svelte"
  - "src-skathi/app/src/lib/components/settings/PluginsTab.svelte"
  - "src-skathi/app/src/lib/components/PluginLinkDialog.svelte"
  - "site/scripts/plugin-avatars.mjs"
  - "src-skathi/plugin-index-keys.txt"
  - "src-skathi/scripts/plugin-index.mjs"
  - "plugins/**"
---

# v2-plugins — the short form

The short form of [`docs/rules/v2-plugins.md`](../../docs/rules/v2-plugins.md): the modules this area is made of,
its rules one paragraph each, and the commands that exercise it.

**Version 2 only.** Plugins are version 2's (`src-skathi/`); version 1 has none.

## Modules

| Path | What lives there |
|---|---|
| `src-skathi/src/plugins/`, `plugins_module.rs`, `app/src/host/{plugins,isolator}.ts` | The host's half: packages, the viewer's decisions, stores and secrets, and the page's typed way to them |
| `app/src/lib/plugins/{manifest,grants,origin,permissions}.ts` | What a package says, what its isolate gets, what it may reach, what the viewer is asked |
| `app/src/lib/plugins/{session,manager}.ts` | One isolate from its creation to its end; which plugins run, and why |
| `app/src/lib/plugins/runtime.svelte.ts`, `surfaces.svelte.ts`, `section.svelte.ts` | The list and the calls; where a plugin draws; its section on the start screen |
| `app/src/lib/plugins/{sources,film,resume-decision}.ts`, `playback.svelte.ts` | Its films: the reference, the checks and mpv's options, where one begins, what the plugin is told |
| `app/src/lib/plugins/{seam,connect,host-shape}.ts` | What is handed over at start: the host, the isolator, the drawing |
| `app/src/lib/plugins/ui/`, `src-skathi/plugin-kit/` | The drawing of a plugin's interface, and the kit its author writes with |
| `app/src/lib/components/plugins/`, `PluginAskDialog.svelte`, `settings/PluginsTab.svelte` | The section's sheet, the consent sheet, the settings |
| `src/plugins/{fetch,index}.rs`, `app/src/lib/plugins/{link-install.svelte,link-limit,card}.ts`, `PluginLinkDialog.svelte`, `PluginFetching.svelte`, `plugins/PluginCard.svelte` | A package by link or from the catalog: the download, the signed index, the question before it |
| `plugins/` (repository root), `site/src/{plugins.ts,views/Plugin*.astro}`, `.github/workflows/plugins*.yml` | The catalog: one entry per plugin, its check, its pages and index; the policy is `plugins/README.md` |

## Rules

- **Nothing in the player is written for a particular plugin.** No plugin's id, name or host is in the player's code, its tests or its documents; the fixtures are made up (`org.example.*`, a loopback server). What a plugin needs that the player lacks is added as something every plugin can use, or not at all. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **What an isolate is given is written in one place, from a manifest read twice.** The host reads the package and refuses a bad one; the page reads the manifest again (`readManifest`, `lib/plugins/manifest.ts`) because it is the side that turns it into `isolator.create`'s options (`grantsOf`, `grants.ts`). A URLPattern is a language (`*`, `:name`, `(…)`), so an entry never goes into one as it came. `native:pluginapi` is given by what is declared, and the host refuses the calls. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A private address is reached by its digits only.** Skathi's `fetch` in an isolate refuses a *name* that resolves to a private address whatever is granted, and says the name did not resolve. So `requestOrigin` refuses home-network names before the viewer is asked (`homeName`, `runtime.svelte.ts`): a question whose "yes" cannot work is not put. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A plugin that is off does nothing, from the line that switched it off.** `setPluginEnabled` marks the record off before anything is awaited; `manager.stop` ends the isolate at whatever point of its start it is, a start under way asks after every wait whether it may go on (`still`), and every call that arrives asks again whether the plugin may run and is the same files (`exposed`). `manager.test.ts` switches one off at each moment of its start and counts the isolates left alive. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **One isolate of a plugin at a time.** Two would write one partition, so the next waits for the last to be gone (`Session.gone`). A plugin starts when something of its own is first wanted, is held by what uses it and stopped after five minutes unheld, or sooner when too many run (`AT_ONCE`); it starts again by itself three times in ten minutes at most. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **Every wait on a plugin has an end.** `taskTime` stops code that never yields; a promise that never settles is bounded by `START_MS` and `CALL_MS` (`session.ts`), and three calls in a row without an answer end the isolate (`silent`), as more than `FLOOD` messages in a second do. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A surface outlives the isolate that draws it.** `surfaces.svelte.ts` owns the element and lends it to a component; a new isolate (a crash, a granted address, another level) mounts the same surface again at the same place. A section steps aside for its film with its page as it stood (`parkPluginSection`). → [v2-plugins](../../docs/rules/v2-plugins.md)
- **The viewer's press is what a plugin may act in the wake of.** `open` for 60 s after a press in that plugin or on its film's card, or 30 s after its film ended; `requestOrigin`'s question and the catalog likewise; a toast while its page is on screen or after a press. A press is forgotten when the viewer opens something else (`forgetGestures`): a slow server's answer does not replace the film they went on to, nor another plugin's the one they pressed for. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A question about a plugin is asked in the player's words, with no default button.** `consentLines` (`permissions.ts`) makes the lines from the manifest, what costs most first; the plugin gives its name, its author, its hosts and one reason per permission, shown as the author's, with the characters that draw nothing or turn a line round taken out. An update shows what it adds against what was agreed (`consentChange`): a host an agreed wildcard covers is not new, a wildcard over agreed hosts is, and so is a withheld permission that is now required. The strip that names the plugin stands outside what scrolls. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **Of a plugin's film the player keeps a record under a reference, never its address.** The reference is `plugin://<id>/<source or _>/<key>`, each part encoded (`pluginRef`, `sources.ts`); `isPrivatePath` answers yes for the address, which keeps it out of every store, room and television's title at once. Its place, its title, its frame, its tracks (by the reference and by its `group`) and the record that it was finished (`frameplayer.finished`) are filed under the reference; removing a plugin deletes them and writes no "forgotten" mark, since installing it again is not the viewer asking to forget. A removal closes the film first, and nothing is installed under the id until the stores read back empty. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **Where a film begins is one pure function** (`decideStart`, `resume-decision.ts`): `startAt` is followed as it is; otherwise the newer of the player's record and the service's `resume`, a service without a time winning; a time in the future counts as now. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A plugin never names an mpv option.** `readOpen` checks an address it may reach, a title, headers and a choice of tracks, and `loadOptions` (`film.ts`) writes each value in mpv's length-prefixed form, where nothing inside a value is syntax. `ytdl=no`, `demuxer=lavf` and a protocol whitelist go with them: yt-dlp is never handed the address, and mpv's own readers never take an answer for a list of other files. An option left out is the viewer's own from `mpv.conf`: what could carry a secret is undone also when the plugin has none, the header list by `-clr` and never by an empty value, which ends the request early. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **What a plugin names and the player fetches goes through the gate.** An `<img>` and mpv would follow a redirect, a playlist or a changed name anywhere, so neither is given an address to fetch on its own: `src/plugins/gate.rs` serves pictures (`/p/<ticket>/…`) and is mpv's `http-proxy` for a plugin's film, and asks the plugin's record at every hop. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A plugin that cannot be stopped is given up, not waited for.** At `vm` a loop over host constructors outlives its own end (argon-chat/skathi#443), so a heartbeat (`BEAT_MS`, `session.ts`) finds it; an isolate that does not go is `stuck`: its partition is held, and the plugin is not started again until the player is. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A film opened from its card is the one `open` returns.** The page plays it under the card's own key and source, whatever the answer says of them, so a plugin cannot answer for one film with the record of another. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **mpv writes what it is given into its own log, so the player blanks it there.** Every `http(s)` address since the session's first plugin film is blanked to its line's end, whatever its server, with the headers, cookies and the proxy's ticket (`blank_in_mpv_log`, `src/logs.rs`): after the opening, when the film is left, when mpv ends and at the next start. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **`state.json` is the truth and the folders follow it.** Set aside, write, save the state; then `Store::settle` deletes what was set aside or puts it back, at every change and every start, so a change the player was ended in is undone. Nothing is installed under a removed plugin's id until what it kept is deleted, its cookies included (`State::leaving`), nor from a second developer's folder, nor over a record whose approved files are gone or changed. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **What is taken back leaves the page's record before anything is awaited**; where the host cannot do it, the list is read again. A list that cannot be read is no news: the last one stands and nothing is stopped; one asked for before a change here is asked for again. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A film's cookies go with it as a list, each with its host, path and `Secure`**, never as a `Cookie` header, which would follow a redirect anywhere (`film_cookies`). A plugin's own headers go to every address the film reaches within what the plugin declared or was granted. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **Every opening has an address of its own** (`addressOfOpening`): the plugin's with a fragment nobody is sent. Never compare the player's path with the plugin's address. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **The kit and the player keep each other's limits**: a list in a prop is sent whole or not at all, and the sizes in `lib/build.mjs` repeat those of `src/plugins/package.rs`. The examples are what authors copy, and have tests. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **After a change to what stands between a plugin and the player, run the hostile one.** `src-skathi/plugin-kit/test/hostile/` is a plugin written to do harm, with its server; its README has the steps. `hostile.test.mjs` holds only its package to the current rules. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A plugin hears of its own films and of nothing else**, and only one that declares `playback` (`send`, `playback.svelte.ts`). Leaving the player waits `LAST_WORD_MS` for the last position (`before-quit.ts`). → [v2-plugins](../../docs/rules/v2-plugins.md)
- **Plugins run in the player's first window only.** An additional window is a process of its own, and two would write one partition (`plugins.available`). → [v2-plugins](../../docs/rules/v2-plugins.md)
- **On Windows a file somebody else is reading cannot be replaced or removed, and nothing is lost for it.** The plugins folder is touched only through `plugins/disk.rs` (half a second of tries, a package moved aside whole); a state that cannot be read is an error and never an empty one; a removed plugin's partition that is held keeps its id from the next one. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A plugin comes to the player three ways, and every one ends at the same sheet.** A file (`.fpplugin`, the player's own file type on both systems: `file-types.json` group `plugin`, rank Owner, an exported UTI on macOS, `file_types.rs` SCHEME `3`), a link `frameplayer2://plugin/install?url=<https>&hash=sha256:<hex>`, or the catalog's `?catalog=<id>` (`pluginLinkFrom`, `link.svelte.ts`). A link fetches nothing until the viewer presses: it raises a question (`offerPluginLink`, `link-install.svelte.ts`), then the host downloads (`plugins/fetch.rs`: HTTPS only, no proxy, at most 16 MiB, every redirect to a public address, at most 5) into one waiting file, checks the hash, and only then is the consent sheet shown, with no default button and the plugin installed off. One link at a time, 10 s of quiet after Cancel and three a minute (`LinkLimit`); a second link while one is open, a missing or wrong hash, `http:` and a userinfo are refused. **From the catalog** is said only when the package's hash is the one the signed index lists for that id, whichever way it came. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **A plugin is shown by one card, and before a press only the site's word goes on it.** `PluginCard.svelte` (`plugins/card.ts`) on a catalog link's first question, from the signed index (`index::card`: the package's own words in its languages, held to it by the catalog's check, and the repository owner's picture from beside the index by its hash, PNG or WebP, ≤ 64 KiB), and on the consent sheet, from the package. A `?url=` question shows only the host and "not reviewed", never the link's own words; nothing is asked of GitHub or the author before the press. → [v2-plugins](../../docs/rules/v2-plugins.md)
- **No way in installs a lower version over a later one** (`not_older`, `plugins/mod.rs`): the viewer removes the plugin to go back. A link or the catalog never replaces a plugin running from a developer's folder (`install_fetched`). → [v2-plugins](../../docs/rules/v2-plugins.md)
- **The catalog's index is believed by its signature, never by its address.** `plugins/index.rs` takes `/plugins/index.json` only with an ed25519 signature (`.sig`, 128 hex digits) over `"FramePlayer2 plugin index v1\n"` and the bytes, by a key of `src-skathi/plugin-index-keys.txt` — never the update feed's key or prefix — and only with a `sequence` no lower than the last it took (`plugin-index.seq`). The site builds it from `plugins/*.json` and the Site workflow signs it (`scripts/plugin-index.mjs`, secret `PLUGINS_INDEX_KEY`), which refuses a key the players do not carry. Rotating: add the new key, ship, then sign with it. → [v2-plugins](../../docs/rules/v2-plugins.md)

## Commands

```bash
# the page's half, with the host, the isolator and the drawing pretended
cd src-skathi/app && bunx vitest run src/lib/plugins
# the kit: Svelte's features, the package, the guide, the hostile plugin's package
cd src-skathi/plugin-kit && bun install && bun run test
# the catalog's tools; an entry as its pull request's check sees it (without --no-rebuild it clones and rebuilds)
node --test plugins/tools/catalog.test.mjs && node plugins/tools/check.mjs --no-rebuild plugins/<id>.json
# a link in the player (a built copy, never the installed one)
open -a <test .app> 'frameplayer2://plugin/install?catalog=org.example.x'
# in the player: the steps are at the top of app/src/dev/plugin-seq.ts, the hostile plugin in plugin-kit/test/hostile/README.md
FPUI_GLASS_SEQ='plugin:log@5000' MPV_LIB_DIR=$PWD/src-skathi/lib src-skathi/scripts/run-macos.sh NAME
```
