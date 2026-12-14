import { describe, expect, it } from 'vitest';
import { isolateOptions } from './isolator';
import type { PluginInfo, PluginPermission } from './plugins';

const plugin = (granted: PluginPermission[], more: Partial<PluginInfo> = {}): PluginInfo => ({
  id: 'org.example.shelf',
  name: 'Shelf',
  version: '1.0.0',
  api: 1,
  author: '',
  description: '',
  hosts: [],
  userHosts: false,
  permissions: granted.map((name) => ({ name, optional: false, granted: true })),
  sections: [],
  settings: false,
  glyph: null,
  labels: {},
  hash: 'h',
  enabled: true,
  approved: true,
  origins: [],
  level: 'vm',
  source: null,
  fetch: [],
  error: null,
  ...more,
});

describe('what an isolate is given', () => {
  it('is the pure modules and nothing else for a plugin that asks for nothing', () => {
    const o = isolateOptions(plugin([]), {});
    expect(o.name).toBe('org.example.shelf');
    expect(o.partition).toBe('org.example.shelf');
    expect(o.net).toBeUndefined();
    expect(o.storage).toBeUndefined();
    expect(o.modules?.some((m) => m.startsWith('native:') || m === 'skathi:image' || m === 'skathi:fs' || m === 'skathi:network')).toBe(false);
  });

  it('has the host module for a store or a secret, and no other native module', () => {
    for (const name of ['storage', 'storage.synced', 'secrets'] as const) {
      expect(isolateOptions(plugin([name]), {}).modules?.filter((m) => m.startsWith('native:'))).toEqual(['native:pluginapi']);
    }
  });

  it('is not given what was asked for and not granted', () => {
    const asked = plugin([], { permissions: [{ name: 'secrets', optional: true, granted: false }, { name: 'net', optional: true, granted: false }], fetch: ['https://api.example.com/*'] });
    const o = isolateOptions(asked, {});
    expect(o.modules).not.toContain('native:pluginapi');
    expect(o.net).toBeUndefined();
  });

  it('reaches the patterns of the record, with cookies of its own', () => {
    expect(isolateOptions(plugin(['net'], { fetch: ['https://api.example.com/*'] }), {}).net).toEqual({ fetch: ['https://api.example.com/*'], cookies: 'own', cache: true });
    expect(isolateOptions(plugin(['net'], { userHosts: true }), {}).net).toBeUndefined();
  });

  it('has more memory in a process of its own', () => {
    const limit = (level: 'vm' | 'process') => isolateOptions(plugin([], { level }), {}).limits?.memory ?? 0;
    expect(limit('process')).toBeGreaterThan(limit('vm'));
  });
});
