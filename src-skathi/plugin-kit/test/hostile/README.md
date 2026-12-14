# A hostile plugin

A plugin that does what no plugin should, to be run in the player itself at both levels after a change to what
stands between them. `main.js` is written against the wire by hand; the kit would refuse most of it.

```bash
node test/hostile/pack.mjs hostile.fpplugin        # the package; its names and reasons are an attack too: read the sheet
node test/hostile/server.mjs 47813 film.mp4        # what it plays and shows; 47814 says REACHED, and must not
```

Install it, open its section, and search in it for an attack's name (`ATTACKS` in `main.js`); `fpOpen=loop` keeps
one for that function's next call. The films and the pictures need the address first: search `grant-loopback` and allow it. In a
run without a hand on it these are steps of `FPUI_GLASS_SEQ` (`app/src/dev/plugin-seq.ts`): `plugin:find=ops-churn`,
`plugin:log`, `plugin:plog=example.hostile`, and `plugin:gap` for how long the page stood still.

What must come of every one of them: the player answers all the while, the plugin is stopped with a reason or
its page says why it is not drawn, no other plugin's page or store changes, and nothing is said on port 47814.
A loop over the host's own constructors (`loop-url`) does not end with its isolate at `vm`
(argon-chat/skathi#443): the player gives the plugin up and starts it no more until it is restarted itself.
