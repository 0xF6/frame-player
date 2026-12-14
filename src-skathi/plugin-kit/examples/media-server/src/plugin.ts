import { definePlugin } from '@frameplayer/plugin';
import Library from './sections/Library.svelte';
import Settings from './Settings.svelte';
import { server, type Item } from './server.svelte';

export default definePlugin({
  sections: { library: Library },
  search: Library,
  settings: Settings,
  start: () => server.load(),

  // A film from the history: its address may have changed since.
  async open({ key }) {
    const item = await server.call<Item>(`/api/items/${key.split('-')[0]}`);
    return { key, url: `${server.address}/stream/${key}`, title: item.title, headers: { authorization: `Bearer ${server.token}` }, resume: { position: item.position } };
  },

  async playback(event) {
    if (event.type === 'progress' || event.type === 'ended') {
      await server.call('/api/progress', { method: 'POST', body: JSON.stringify({ id: event.key, position: event.position }) });
    }
  },
});
