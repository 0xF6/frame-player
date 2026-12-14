# Plugins

Packages of somebody else's code installed into version 2 of the player: what one is given, when it
runs, what it may do to the player and what the player remembers of its films.

Part of the rule book: its short form, [`.claude/rules/plugins.md`](../../.claude/rules/plugins.md),
carries each rule here in one paragraph (and [`CLAUDE.md`](../../CLAUDE.md) the few that hold anywhere).

**Version 2 only.** Version 1 has no plugins, and nothing here is a rule of `src/` or `src-tauri/`.

- **Nothing in the player is written for a particular plugin.** No plugin's id, name or host is in the player's code, its tests or its documents; the fixtures are made up (`org.example.*`, a loopback server). What a plugin needs that the player lacks is added as something every plugin can use, or not at all.

- **What an isolate is given is written in one place, from a manifest read twice.** The host reads the package and refuses a bad one; the page reads the manifest again (`readManifest`, `lib/plugins/manifest.ts`) because it is the side that turns it into `isolator.create`'s options (`grantsOf`, `grants.ts`). A URLPattern is a language (`*`, `:name`, `(…)`), so an entry never goes into one as it came: `readHost` lets host characters through and nothing else, `originPattern` writes a granted address from a parsed URL and escapes the colons of an IPv6 literal, which are otherwise a syntax error or a named group. A call the manifest does not declare is absent in the isolate, not refused; an optional permission the viewer has not given counts as not declared (`may`). `grants.test.ts` runs the options of hostile manifests.

- **A private address is reached by its digits only.** Skathi's `fetch` in an isolate refuses a *name* that resolves to a private address whatever is granted, and says the name did not resolve. So `requestOrigin` refuses home-network names before the viewer is asked (`homeName`, `runtime.svelte.ts`): a question whose "yes" cannot work is not put.

- **A plugin that is off does nothing, from the line that switched it off.** `setPluginEnabled` marks the record off before anything is awaited; `manager.stop` ends the isolate at whatever point of its start it is, a start under way asks after every wait whether it may go on (`still`), and every call that arrives asks again whether the plugin may run and is the same files (`exposed`). `manager.test.ts` switches one off at each moment of its start and counts the isolates left alive.

- **One isolate of a plugin at a time.** Two would write one partition, so the next waits for the last to be gone (`Session.gone`). A plugin starts when something of its own is first wanted, is held by what uses it (a surface, its film playing: `hold` / `release`) and is stopped after `IDLE_MS` unheld. After an end that is not its code's own word it starts again by itself, only while held, at most `RESTARTS` times in `RESTART_WINDOW_MS`; otherwise the place it drew in says why and offers Restart.

- **Every wait on a plugin has an end.** `taskTime` stops code that never yields; a promise that never settles is bounded by `START_MS` and `CALL_MS` (`session.ts`), and three calls in a row without an answer end the isolate (`silent`), as more than `FLOOD` messages in a second do.

- **A surface outlives the isolate that draws it.** `surfaces.svelte.ts` owns the element and lends it to a component; a new isolate (a crash, a granted address, another level) mounts the same surface again at the same place. A section steps aside for its film with its page as it stood (`parkPluginSection`). A message names its surface, and one that names another plugin's is not heard.

- **The viewer's press is what a plugin may act in the wake of.** `open` for 60 s after a press in that plugin or on its film's card, or 30 s after its film ended; `requestOrigin`'s question and the catalog likewise; a toast while its page is on screen or after a press. A press is forgotten when the viewer opens something else (`forgetGestures`): a slow server's answer does not replace the film they went on to.

- **A question about a plugin is asked in the player's words, with no default button.** `consentLines` (`permissions.ts`) makes the lines from the manifest, what costs most first; the plugin gives its name, its author, its hosts and one reason per permission, shown as the author's. An update shows what it adds against what was agreed (`consentChange`): a host an agreed wildcard covers is not new, a wildcard over agreed hosts is. Installing is by the hash the viewer was shown. The strip that names the plugin stands over every page of its section, because a page in the player's own look that asks for a password must not pass for the player.

- **Of a plugin's film the player keeps a record under a reference, never its address.** The reference is `plugin://<id>/<source or _>/<key>`, each part encoded (`pluginRef`, `sources.ts`); `isPrivatePath` answers yes for the address, which keeps it out of every store, room and television's title at once. Its place, its title, its frame, its tracks (by the reference and by its `group`) and the record that it was finished (`frameplayer.finished`) are filed under the reference; removing a plugin deletes them and writes no "forgotten" mark, since installing it again is not the viewer asking to forget. A card is opened by asking the plugin for the film (`openFilm`). Headers and cookies go to mpv as options of the one file and are taken out of a report by value (`carriedSecrets`). `film-history.test.ts` reads every store back as text.

- **Where a film begins is one pure function** (`decideStart`, `resume-decision.ts`): `startAt` is followed as it is; otherwise the newer of the player's record and the service's `resume`, a service without a time winning; a time in the future counts as now.

- **A plugin never names an mpv option.** `readOpen` checks an address it may reach, a title, headers and a choice of tracks, and `loadOptions` (`film.ts`) writes each value in mpv's length-prefixed form, where nothing inside a value is syntax. `ytdl=no` goes with them, so a failure does not hand the address to yt-dlp.

- **A plugin hears of its own films and of nothing else**, and only one that declares `playback` (`send`, `playback.svelte.ts`). Leaving the player waits `LAST_WORD_MS` for the last position (`before-quit.ts`).

- **Plugins run in the player's first window only.** An additional window is a process of its own, and two would write one partition (`plugins.available`).

- **On Windows a file somebody else is reading cannot be replaced or removed, and nothing is lost for it.** Every write, move and read of the plugins folder goes through `plugins/disk.rs`, which tries again for half a second (a virus scanner reads whatever was just written). A package is moved aside whole before it is replaced or deleted, so a file held for longer refuses the update and leaves the plugin as it was; what was moved aside and could not be deleted goes the next time. `State::load` tells a file that cannot be read now from one that is not there: the first is an error, because an empty state saved over it would drop every plugin's approval. A partition that cannot be deleted does not keep the plugin either: `sweep_partitions` deletes those of plugins that are gone, at the first list of a run and before an installation, which would otherwise find the old session cookies.
