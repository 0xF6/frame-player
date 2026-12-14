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
---

# plugins — the short form

The short form of [`docs/rules/plugins.md`](../../docs/rules/plugins.md): the modules this area is made of,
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

## Rules

- **Nothing in the player is written for a particular plugin.** No plugin's id, name or host is in the player's code, its tests or its documents; the fixtures are made up (`org.example.*`, a loopback server). What a plugin needs that the player lacks is added as something every plugin can use, or not at all. → [plugins](../../docs/rules/plugins.md)
- **What an isolate is given is written in one place, from a manifest read twice.** The host reads the package and refuses a bad one; the page reads the manifest again (`readManifest`, `lib/plugins/manifest.ts`) because it is the side that turns it into `isolator.create`'s options (`grantsOf`, `grants.ts`). A URLPattern is a language (`*`, `:name`, `(…)`), so an entry never goes into one as it came. → [plugins](../../docs/rules/plugins.md)
- **A private address is reached by its digits only.** Skathi's `fetch` in an isolate refuses a *name* that resolves to a private address whatever is granted, and says the name did not resolve. So `requestOrigin` refuses home-network names before the viewer is asked (`homeName`, `runtime.svelte.ts`): a question whose "yes" cannot work is not put. → [plugins](../../docs/rules/plugins.md)
- **A plugin that is off does nothing, from the line that switched it off.** `setPluginEnabled` marks the record off before anything is awaited; `manager.stop` ends the isolate at whatever point of its start it is, a start under way asks after every wait whether it may go on (`still`), and every call that arrives asks again whether the plugin may run and is the same files (`exposed`). `manager.test.ts` switches one off at each moment of its start and counts the isolates left alive. → [plugins](../../docs/rules/plugins.md)
- **One isolate of a plugin at a time.** Two would write one partition, so the next waits for the last to be gone (`Session.gone`). A plugin starts when something of its own is first wanted, is held by what uses it and stopped after five minutes unheld; it starts again by itself three times in ten minutes at most. → [plugins](../../docs/rules/plugins.md)
- **Every wait on a plugin has an end.** `taskTime` stops code that never yields; a promise that never settles is bounded by `START_MS` and `CALL_MS` (`session.ts`), and three calls in a row without an answer end the isolate (`silent`), as more than `FLOOD` messages in a second do. → [plugins](../../docs/rules/plugins.md)
- **A surface outlives the isolate that draws it.** `surfaces.svelte.ts` owns the element and lends it to a component; a new isolate (a crash, a granted address, another level) mounts the same surface again at the same place. A section steps aside for its film with its page as it stood (`parkPluginSection`). → [plugins](../../docs/rules/plugins.md)
- **The viewer's press is what a plugin may act in the wake of.** `open` for 60 s after a press in that plugin or on its film's card, or 30 s after its film ended; `requestOrigin`'s question and the catalog likewise; a toast while its page is on screen or after a press. A press is forgotten when the viewer opens something else (`forgetGestures`): a slow server's answer does not replace the film they went on to. → [plugins](../../docs/rules/plugins.md)
- **A question about a plugin is asked in the player's words, with no default button.** `consentLines` (`permissions.ts`) makes the lines from the manifest, what costs most first; the plugin gives its name, its author, its hosts and one reason per permission, shown as the author's. An update shows what it adds against what was agreed (`consentChange`): a host an agreed wildcard covers is not new, a wildcard over agreed hosts is. → [plugins](../../docs/rules/plugins.md)
- **Of a plugin's film the player keeps a record under a reference, never its address.** The reference is `plugin://<id>/<source or _>/<key>`, each part encoded (`pluginRef`, `sources.ts`); `isPrivatePath` answers yes for the address, which keeps it out of every store, room and television's title at once. Its place, its title, its frame, its tracks (by the reference and by its `group`) and the record that it was finished (`frameplayer.finished`) are filed under the reference; removing a plugin deletes them and writes no "forgotten" mark, since installing it again is not the viewer asking to forget. → [plugins](../../docs/rules/plugins.md)
- **Where a film begins is one pure function** (`decideStart`, `resume-decision.ts`): `startAt` is followed as it is; otherwise the newer of the player's record and the service's `resume`, a service without a time winning; a time in the future counts as now. → [plugins](../../docs/rules/plugins.md)
- **A plugin never names an mpv option.** `readOpen` checks an address it may reach, a title, headers and a choice of tracks, and `loadOptions` (`film.ts`) writes each value in mpv's length-prefixed form, where nothing inside a value is syntax. `ytdl=no` goes with them, so a failure does not hand the address to yt-dlp. → [plugins](../../docs/rules/plugins.md)
- **A plugin hears of its own films and of nothing else**, and only one that declares `playback` (`send`, `playback.svelte.ts`). Leaving the player waits `LAST_WORD_MS` for the last position (`before-quit.ts`). → [plugins](../../docs/rules/plugins.md)
- **Plugins run in the player's first window only.** An additional window is a process of its own, and two would write one partition (`plugins.available`). → [plugins](../../docs/rules/plugins.md)
- **On Windows a file somebody else is reading cannot be replaced or removed, and nothing is lost for it.** The plugins folder is touched only through `plugins/disk.rs` (half a second of tries, a package moved aside whole); a state that cannot be read is an error and never an empty one; a removed plugin's partition that was held is deleted by `sweep_partitions` later. → [plugins](../../docs/rules/plugins.md)

## Commands

```bash
# the page's half, with the host, the isolator and the drawing pretended
cd src-skathi/app && bunx vitest run src/lib/plugins
```
