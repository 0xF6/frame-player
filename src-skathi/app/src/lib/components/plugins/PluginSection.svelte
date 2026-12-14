<script lang="ts">
  /// A plugin's section, open over the start screen: a sheet of the catalog's shape with the plugin's
  /// surface in it.
  ///
  /// The sheet, its head, its search field and the strip that says whose page this is are the
  /// player's. The strip is always there: a page in the player's own look that asks for a password
  /// must not be taken for the player asking.
  import { tick } from 'svelte';

  import Dialog from '$lib/components/Dialog.svelte';
  import SurfaceSlot from '$lib/components/plugins/SurfaceSlot.svelte';
  import Glyph from '$lib/components/start/Glyph.svelte';
  import { locale, t } from '$lib/i18n.svelte';
  import { spin } from '$lib/loop';
  import { pluginById } from '$lib/plugins/runtime.svelte';
  import { closePluginSection, leaveScroll, pluginSection, returnScroll, setQuery } from '$lib/plugins/section.svelte';
  import type { Surface } from '$lib/plugins/surfaces.svelte';
  import { pluginName, sectionTitle } from '$lib/plugins/words';

  const at = $derived(pluginSection.open);
  const plugin = $derived(at ? pluginById(at.plugin) : undefined);
  const shown = $derived(pluginSection.shown);
  const name = $derived(plugin ? pluginName(plugin, locale()) : '');
  const title = $derived(shown?.title || (plugin && at ? sectionTitle(plugin, locale(), at.section) : ''));
  const searchable = $derived(plugin?.manifest.sections?.some((s) => s.id === at?.section && s.search) ?? false);
  const busy = $derived(shown?.busy || pluginSection.next !== null);

  /// Each page comes back scrolled to where it was left: the section behind a film, the section
  /// behind a search. How far is noted as the page scrolls; at the moment of leaving there is no box
  /// left to ask.
  function keepScroll(surface: Surface) {
    return (node: HTMLElement) => {
      const box = node.closest<HTMLElement>('.settings-body');
      if (!box) return;
      const back = returnScroll(surface);
      let top = back;
      let ready = false;
      const note = () => {
        if (ready) top = box.scrollTop;
      };
      box.addEventListener('scroll', note, { passive: true });
      void tick().then(() => {
        box.scrollTop = back;
        ready = true;
      });
      return () => {
        box.removeEventListener('scroll', note);
        leaveScroll(surface, top);
      };
    };
  }
</script>

{#if at && plugin && shown}
  <Dialog {title} variant="catalog" scrollable onclose={closePluginSection}>
    <div class="ps-bar">
      <div class="ps-whose">
        <Glyph name="grid" size={14} path={plugin.manifest.glyph} />
        <span>{t('plugin.whose', { name })}</span>
        {#if busy}<span class="ps-turn" {@attach spin}><Glyph name="refresh" size={13} /></span>{/if}
      </div>
      {#if searchable}
        <div class="ps-search">
          <Glyph name="search" />
          <input
            type="text"
            spellcheck="false"
            autocapitalize="off"
            autocomplete="off"
            placeholder={t('plugin.search')}
            aria-label={t('plugin.search')}
            value={pluginSection.query}
            oninput={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
      {/if}
    </div>
    <!-- A floor under the page, so that the sheet does not jump between a short page and a long one. -->
    {#key shown}
      <div class="ps-page" {@attach keepScroll(shown)}><SurfaceSlot surface={shown} /></div>
    {/key}
  </Dialog>
{/if}

<style>
  .ps-page {
    min-height: min(520px, calc(var(--win-h) - 300px));
  }

  .ps-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 16px;
    min-height: 34px;
    margin-bottom: 14px;
  }

  .ps-whose {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    color: var(--fg3);
    font-size: 12.5px;
  }

  /* The start screen's search field, in the sheet. */
  .ps-search {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 1;
    min-width: 200px;
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--line-hi);
    border-radius: var(--r1);
    background: var(--card);
    color: var(--fg3);
  }

  .ps-search:focus-within {
    border-color: var(--accent-hi);
  }

  .ps-search input {
    flex: 1;
    min-width: 0;
    height: 26px;
    color: var(--fg);
    font-size: 14px;
  }

  .ps-search input:focus-visible {
    outline: none;
  }

  .ps-turn {
    display: grid;
    place-items: center;
  }
</style>
