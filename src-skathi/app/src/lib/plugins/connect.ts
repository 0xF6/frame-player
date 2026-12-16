/** Hands the plugin system what it stands on (`seam.ts`). Imported once, by the page. */
import { createIsolate, pluginLevelSupport } from '$host/isolator';
import {
  blankPluginLog, devPluginFolder, grantPluginOrigin, inspectPlugin, installPlugin, listPlugins, pluginCode, pluginFilmCookies, pluginFilmProxy,
  pinPluginOrigin, pluginPictures, pluginRefusals, privateAddresses, removePlugin,
  revokePluginOrigin, setPluginEnabled, setPluginLevel, setPluginPermission,
} from '$host/plugins';

import { choiceLists } from './grants';
import { codeOf, recordOf } from './host-shape';
import { connectPlugins } from './seam';
import { mountSurface } from './ui/mount';

export function connect(): void {
  const runs = pluginLevelSupport('vm').available || pluginLevelSupport('process').available;
  connectPlugins({
    host: {
      list: async () => (await listPlugins()).map(recordOf),
      inspect: async (path) => {
        const { plugin, installed } = await inspectPlugin(path);
        const { manifest, locales, hash } = recordOf(plugin);
        if (plugin.error) throw plugin.error;
        // A package that is not installed has no source of its own yet: it is the file being looked at.
        return { manifest, locales, hash, from: path.split(/[/\\]/).at(-1), installed: installed && recordOf(installed) };
      },
      install: async (path, hash, choice) => {
        const { give, refuse } = choiceLists(choice);
        return recordOf(await installPlugin(path, hash, give, refuse));
      },
      setEnabled: async (id, on, hash, choice) => {
        const { give, refuse } = choiceLists(choice);
        return recordOf(await setPluginEnabled(id, on, hash, give, refuse));
      },
      remove: removePlugin,
      source: async (id) => codeOf(await pluginCode(id)),
      grantOrigin: grantPluginOrigin,
      revokeOrigin: revokePluginOrigin,
      privateAddresses,
      pinOrigin: pinPluginOrigin,
      setLevel: setPluginLevel,
      setPermission: setPluginPermission,
      filmCookies: pluginFilmCookies,
      pictures: pluginPictures,
      filmProxy: pluginFilmProxy,
      refusals: pluginRefusals,
      blankLog: blankPluginLog,
      devFolder: async (path) => recordOf(await devPluginFolder(path)),
    },
    isolator: runs ? { create: createIsolate, supports: pluginLevelSupport } : null,
    mountSurface,
  });
}
