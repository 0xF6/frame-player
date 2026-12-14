<script lang="ts">
  import { t, toast, view } from '@frameplayer/plugin';
  import { server, SignedOut, type Item } from '../server.svelte';
  import SignIn from '../SignIn.svelte';
  import Title from '../Title.svelte';

  // The same component is the search: there `query` comes from the player.
  let { kind, query }: { kind: string; query?: string } = $props();

  const place = view();
  // svelte-ignore state_referenced_locally
  let words = $state(query ?? '');
  let shelves = $state.raw<{ id: string; title: string; items: Item[] }[] | null>(null);
  let found = $state.raw<Item[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let failed = $state(false);
  let open = $state.raw<Item | null>(null);

  const shown = (items: Item[]) => (server.hideWatched ? items.filter((i) => i.position < i.minutes * 57) : items);

  async function guarded(work: () => Promise<void>) {
    loading = true;
    failed = false;
    place.busy(true);
    try {
      await work();
    } catch (e) {
      if (e instanceof SignedOut) await server.signOut();
      else failed = true;
    } finally {
      loading = false;
      place.busy(false);
    }
  }

  const home = () => guarded(async () => void (shelves = (await server.call<{ shelves: typeof shelves }>('/api/home')).shelves));

  let asked = 0;
  function search(from: number) {
    const mine = ++asked;
    const q = words.trim();
    return guarded(async () => {
      const page = await server.call<{ total: number; items: Item[] }>(`/api/items?q=${encodeURIComponent(q)}&from=${from}`);
      // An answer to words that have changed since is dropped.
      if (mine !== asked) return;
      total = page.total;
      found = from ? [...found, ...page.items] : page.items;
    });
  }

  $effect(() => {
    if (server.signedIn && !shelves && !failed) void home();
  });
  $effect(() => {
    if (!server.signedIn || words.trim() === '') return;
    const timer = setTimeout(() => void search(0), 150);
    return () => clearTimeout(timer);
  });
  $effect(() => place.title(open?.title ?? (server.name || t('library'))));
</script>

{#snippet card(item: Item)}
  <fp-card
    title={item.title}
    subtitle={String(item.year)}
    image={server.picture(item.art)}
    badge={item.series ? t('badge.series') : undefined}
    progress={item.series ? 0 : item.position / 60 / item.minutes}
    onpress={() => (open = item)}
  />
{/snippet}

{#if !server.ready}
  <fp-spinner label={t('loading')} />
{:else if !server.signedIn}
  <SignIn />
{:else if open}
  <Title item={open} onback={() => (open = null)} />
{:else}
  {#if kind !== 'search'}
    <fp-input label={t('search')} hidelabel placeholder={t('search')} kind="search" value={words} oninput={(e) => (words = e.value)} />
  {/if}
  {#if failed}
    <fp-message kind="error" title={t('failed')} text={t('failed_text')}>
      <fp-button icon="refresh" onpress={home}>{t('again')}</fp-button>
    </fp-message>
  {:else if words.trim()}
    {#if found.length || loading}
      <fp-grid label={t('search')} busy={loading && found.length < Math.max(total, 1)} onend={() => found.length < total && search(found.length)}>
        {#each found as item (item.id)}{@render card(item)}{/each}
      </fp-grid>
    {:else}
      <fp-message icon="search" title={t('nothing')} text={t('nothing_text', { words })} />
    {/if}
  {:else if shelves}
    {#each shelves as shelf (shelf.id)}
      {@const items = shown(shelf.items)}
      {#if items.length}
        <fp-shelf title={t(`shelf.${shelf.title}`)} more={shelf.id === 'films' ? t('all') : undefined} onmore={() => toast(t('all_toast'))}>
          {#each items as item (item.id)}{@render card(item)}{/each}
        </fp-shelf>
      {/if}
    {/each}
  {:else}
    <fp-shelf title={t('loading')} busy />
  {/if}
{/if}
