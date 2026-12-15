<script lang="ts">
  /// A question about a plugin that only the viewer can answer: install this package, switch on these
  /// files, let this plugin reach this address.
  ///
  /// **Every word here is the player's.** The plugin supplies its name, its author, its addresses and
  /// one line of reason for each permission, shown as the author's; the sentences come from the
  /// dictionaries, so a plugin cannot word its own consent.
  ///
  /// **Neither answer is the default button**: one of them lets somebody else's code run or talk to a
  /// server, and a keystroke meant for something else must not give that.
  import Dialog from '$lib/components/Dialog.svelte';
  import ConsentLines from '$lib/components/plugins/ConsentLines.svelte';
  import PluginCard from '$lib/components/plugins/PluginCard.svelte';
  import { cardOfPackage } from '$lib/plugins/card';
  import Glyph from '$lib/components/start/Glyph.svelte';
  import { APP_NAME } from '$lib/app-name';
  import { locale, t } from '$lib/i18n.svelte';
  import { consentChange, consentLines, offline, sameFile } from '$lib/plugins/permissions';
  import type { PluginAsk } from '$lib/plugins/runtime.svelte';
  import { hostOf } from '$lib/plugins/link-install.svelte';
  import { spacedFingerprint } from '$lib/plugins/runtime.svelte';
  import { pluginName } from '$lib/plugins/words';

  interface Props {
    /// A link's own two questions are `PluginLinkDialog`'s.
    ask: Exclude<PluginAsk, { kind: 'link' | 'notice' }>;
    onAnswer: (yes: boolean) => void;
  }

  let { ask, onAnswer }: Props = $props();

  const pack = $derived(ask.kind === 'install' ? ask.inspection : ask.plugin);
  const manifest = $derived(pack.manifest);
  /// Only against files the viewer agreed to is there a difference to show.
  const was = $derived(ask.kind === 'install' && ask.inspection.installed?.approved ? ask.inspection.installed : null);
  const name = $derived(pluginName(pack, locale()));
  const change = $derived(was ? consentChange(was.manifest, manifest, was.refused) : null);
  const asked = $derived(change ? change.added : consentLines(manifest));
  const weighty = $derived(asked.filter((l) => l.tier !== 'info'));
  const small = $derived(asked.filter((l) => l.tier === 'info'));
  const moved = $derived(was?.from && pack.from && !sameFile([was.from, was.manifest.version], [pack.from, pack.manifest.version]) ? pack.from : null);
  const title = $derived(
    ask.kind === 'origin' ? t('plugin.ask_origin_title', { name })
    : ask.kind === 'certificate' ? t('plugin.ask_certificate_title', { name })
    : ask.kind === 'enable' ? t('plugin.ask_enable_title', { name })
    : was ? t('plugin.ask_update_title', { name })
    : t('plugin.ask_install_title', { name }),
  );
  /// Where a downloaded package came from. "From the catalog" is the host's word that these files are in
  /// the signed index (`plugins/fetch.rs`), never the link's.
  const downloaded = $derived(ask.kind === 'install' ? (ask.downloaded ?? null) : null);
  /// The same card a catalog link's first question showed, now from the package's own manifest; the
  /// catalog's category and picture only for the files the signed index names.
  const card = $derived(ask.kind === 'install' ? cardOfPackage(pack, locale(), downloaded?.catalog ? (downloaded.from ?? null) : null) : null);
  const yes = $derived(
    t(ask.kind === 'origin' ? 'plugin.ask_allow' : ask.kind === 'certificate' ? 'plugin.ask_trust' : ask.kind === 'enable' ? 'plugin.ask_enable' : was ? 'plugin.ask_update' : 'plugin.ask_install'),
  );
</script>

<Dialog {title} variant="link" onclose={() => onAnswer(false)}>
  {#if ask.kind === 'origin'}
    <div class="ask-address" data-selectable>{ask.origin}</div>
    <div class="ask-body">{t('plugin.ask_origin_body')}</div>
    {#if ask.addresses.length}
      <div class="ask-head">{t('plugin.ask_origin_addresses')}</div>
      <div class="ask-body" data-selectable>{#each ask.addresses as address (address)}<div>{address}</div>{/each}</div>
    {/if}
    {#if ask.origin.startsWith('http://')}
      <div class="note wait"><Glyph name="warn" />{t('plugin.ask_origin_http')}</div>
    {/if}
  {:else if ask.kind === 'certificate'}
    <div class="ask-address" data-selectable>{ask.origin}</div>
    <div class="ask-body">{t('plugin.ask_certificate_body')}</div>
    <div class="ask-head">{t('plugin.fingerprint')}</div>
    <div class="ask-address ask-print" data-selectable>{spacedFingerprint(ask.fingerprint)}</div>
    {#if ask.changed}
      <div class="note wait"><Glyph name="warn" />{t('plugin.ask_certificate_changed')}</div>
    {/if}
  {:else}
    {#if card}
      <!-- Its servers are in the lines below, with what each permission is for. -->
      <PluginCard {card} hosts={false} badge={downloaded ? (downloaded.catalog ? 'catalog' : 'link') : null} host={downloaded ? hostOf(downloaded.url) : ''} />
    {/if}
    <div class="ask-facts">
      {#if was}<span>{t('plugin.ask_versions', { from: was.manifest.version, to: manifest.version })}</span>{:else if !card}<span>{t('plugin.version', { version: manifest.version })}</span>{/if}
      {#if manifest.author && !card}<span>{t('plugin.author', { author: manifest.author })}</span>{/if}
      <span data-selectable>{manifest.id}</span>
    </div>
    {#if downloaded}<div class="ask-url" data-selectable>{downloaded.url}</div>{/if}
    <div class="ask-body">{t('plugin.ask_code', { app: APP_NAME })}</div>
    {#if moved}<div class="note wait"><Glyph name="warn" />{t('plugin.ask_moved', { from: moved })}</div>{/if}
    {#if change}
      {#if change.added.length}<div class="ask-head">{t('plugin.ask_added')}</div>{:else}<div class="ask-body">{t('plugin.ask_nothing_new')}</div>{/if}
    {/if}
    <ConsentLines of={pack} lines={weighty} {was} />
    {#if !change && offline(manifest)}<div class="ask-body">{t('plugin.ask_no_network')}</div>{/if}
    {#if small.length}
      <details class="ask-more" open={!weighty.length}>
        <summary>{t('plugin.ask_also')}</summary>
        <ConsentLines of={pack} lines={small} flat />
      </details>
    {/if}
    {#if change?.removed.length && was}
      <div class="ask-head">{t('plugin.ask_removed')}</div>
      <ConsentLines of={was} lines={change.removed} gone flat />
    {/if}
    {#if change?.same.length}
      <details class="ask-more">
        <summary>{t('plugin.ask_same')}</summary>
        <ConsentLines of={pack} lines={change.same} flat />
      </details>
    {/if}
    {#if ask.kind === 'install' && !ask.inspection.installed}
      <div class="ask-body ask-last">{t('plugin.ask_installed_off')}</div>
    {/if}
  {/if}
  {#snippet footer()}
    <button class="btn-fill" onclick={() => onAnswer(false)}>{t('plugin.cancel')}</button>
    <span class="dlg-space"></span>
    <button class="btn-outline" onclick={() => onAnswer(true)}>{yes}</button>
  {/snippet}
</Dialog>

<style>
  .ask-facts {
    display: flex;
    flex-wrap: wrap;
    column-gap: 14px;
    margin-bottom: 10px;
    color: var(--fg3);
    font-size: 12.5px;
  }

  .ask-body {
    margin-bottom: 12px;
    color: var(--fg2);
    font-size: 13.5px;
    line-height: 1.45;
  }

  .ask-body.ask-last {
    margin-bottom: 0;
    color: var(--fg3);
    font-size: 12.5px;
  }

  .ask-head {
    margin-bottom: 6px;
    color: var(--fg);
    font-size: 13.5px;
  }

  .ask-address {
    margin-bottom: 12px;
    padding: 9px 12px;
    border-radius: var(--r1);
    background: var(--card);
    color: var(--fg);
    font-size: 14px;
    overflow-wrap: anywhere;
  }

  .ask-url {
    margin-bottom: 12px;
    color: var(--fg3);
    font-size: 11.5px;
    overflow-wrap: anywhere;
  }

  .ask-print {
    font-size: 12.5px;
    line-height: 1.5;
  }

  .ask-more summary {
    margin-bottom: 6px;
    color: var(--fg2);
    font-size: 13px;
    cursor: default;
  }
</style>
