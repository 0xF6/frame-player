// The isolate a plugin's code runs in (`skathi:isolator`), made in one place so that what a plugin is
// given is decided in one place: from the host's record of it (`PluginInfo`), never from a list a
// caller writes. What the plugin did not declare is absent in there, not refused.
//
// The isolate's `name` is the plugin's id: `native:pluginapi` knows its caller by it
// (`plugins_module.rs`). The partition is the id too, so a plugin's cookies and cache are its own, and
// the host reads them for mpv (`pluginCookieHeader`).
import { IsolateError, isolator, type HostFunction, type Isolate, type IsolateExit, type IsolateModule, type IsolateOptions } from 'skathi:isolator';

import type { PluginCode, PluginInfo, PluginLevel, PluginPermission } from './plugins';

export { IsolateError };
export type { HostFunction, Isolate, IsolateExit, IsolateModule };

const MIB = 1024 * 1024;

/** The `skathi:*` modules that compute and reach nothing. */
const PURE = ['binary', 'collections', 'encoding', 'numeric', 'text', 'time', 'toml', 'units'].map((name) => `skathi:${name}`);

/** A task of a plugin's that runs longer ends its isolate (reason `timeout`). */
const TASK_MS = 2000;
/** At `process` the limit is the whole helper's, engine included. */
const MEMORY: Record<PluginLevel, number> = { vm: 64 * MIB, process: 192 * MIB };

/** The grants of a plugin's isolate. Exported for its test. */
export function isolateOptions(plugin: PluginInfo, expose: Record<string, HostFunction>): IsolateOptions {
  const has = (name: PluginPermission) => plugin.permissions.some((p) => p.name === name && p.granted);
  const keeps = has('storage') || has('storage.synced') || has('secrets');
  return {
    level: plugin.level,
    name: plugin.id,
    partition: plugin.id,
    modules: [...PURE, ...(keeps ? ['native:pluginapi'] : []), ...(has('image') ? ['skathi:image'] : [])],
    expose: { player: expose },
    // `cache` and `cookies` are refused without a pattern, and a grant of no pattern is no grant.
    ...(has('net') && plugin.fetch.length > 0 ? { net: { fetch: plugin.fetch, cookies: 'own', cache: true } as const } : {}),
    limits: { memory: MEMORY[plugin.level], taskTime: TASK_MS },
    // As in `grantsOf` (`lib/plugins/grants.ts`), and for its reason.
    ...(plugin.level === 'process' ? { jit: true } : {}),
  };
}

/** Whether this host can run plugins at a level, and why not. */
export function pluginLevelSupport(level: PluginLevel): { available: boolean; reason?: string } {
  const { available, reason } = isolator.supports(level);
  return { available, reason };
}

/** An isolate with the options the page's own `lib/plugins/grants.ts` wrote from the plugin's record. */
export const createIsolate = (options: IsolateOptions): Promise<Isolate> => isolator.create(options);

/**
 * An isolate for `plugin`, with nothing run in it yet: listen to it first (`onmessage`, `onerror`,
 * `exited`), then `runPlugin`. `expose` is what the plugin imports from `host:player`: the caller puts
 * in only what the plugin declared.
 */
export function createPluginIsolate(plugin: PluginInfo, expose: Record<string, HostFunction>): Promise<Isolate> {
  return isolator.create(isolateOptions(plugin, expose));
}

/** Runs the plugin's module and answers it, for its exports to be called. */
export function runPlugin(isolate: Isolate, plugin: PluginInfo, code: PluginCode): Promise<IsolateModule> {
  isolate.define('plugin', { source: code.main, url: `plugin://${plugin.id}/main.js` });
  return isolate.import('plugin');
}
