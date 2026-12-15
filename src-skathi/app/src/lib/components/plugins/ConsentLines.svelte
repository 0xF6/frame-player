<script lang="ts">
  /// What a plugin asks for, line by line. The sentences are the player's; the plugin's own reason
  /// stands under its line, marked as the author's.
  import Glyph from '$lib/components/start/Glyph.svelte';
  import { locale, t, type MessageKey } from '$lib/i18n.svelte';
  import { IS_MAC } from '$lib/platform';
  import { may } from '$lib/plugins/grants';
  import type { ConsentLine, Group } from '$lib/plugins/permissions';
  import type { Locales, Manifest, Permission, PluginRecord } from '$lib/plugins/types';
  import { reasonWords } from '$lib/plugins/words';

  interface Props {
    of: { manifest: Manifest; locales: Locales };
    lines: ConsentLine[];
    /// No longer asked for: struck out, and without its reason.
    gone?: boolean;
    /// The informational ones alone: no groups.
    flat?: boolean;
    /// The plugin as it stands, of an update: what the viewer gave it stays given.
    was?: PluginRecord | null;
  }

  let { of, lines, gone = false, flat = false, was = null }: Props = $props();

  const GROUPS: { id: Group; label: MessageKey }[] = [
    { id: 'network', label: 'plugin.group_network' },
    { id: 'data', label: 'plugin.group_data' },
    { id: 'player', label: 'plugin.group_player' },
  ];
  /// The permission a line is about, where there is one: an optional one is said to be.
  const NAMES: Partial<Record<ConsentLine['id'], Permission>> = {
    hosts: 'net', hosts_wide: 'net', user_hosts: 'net', secrets: 'secrets', playback: 'playback', open: 'player.open',
    catalog: 'catalog.open', storage: 'storage', synced: 'storage.synced', toast: 'toast', image: 'image', browser: 'browser',
  };

  const parts = $derived(flat ? [{ id: 'all', label: null, lines }] : GROUPS.map((g) => ({ ...g, lines: lines.filter((l) => l.group === g.id) })).filter((g) => g.lines.length));
  const optional = (line: ConsentLine) => of.manifest.permissions.some((p) => p.name === NAMES[line.id] && p.optional);
  const given = (line: ConsentLine) => !!was && may(was, NAMES[line.id] as Permission);
  const words = (line: ConsentLine): string => {
    if (line.id === 'secrets') return t(IS_MAC ? 'plugin.perm_secrets_mac' : 'plugin.perm_secrets_win');
    return t(`plugin.perm_${line.id}` as MessageKey, line.id === 'sections' ? { n: of.manifest.sections?.length ?? 0 } : {});
  };
</script>

{#each parts as part (part.id)}
  {#if part.label}<div class="cl-group">{t(part.label)}</div>{/if}
  <ul class="cl" class:gone>
    {#each part.lines as line (line.id)}
      <li class:high={line.tier === 'high'} class:sensitive={line.tier === 'sensitive'}>
        <div class="cl-line">
          <span class="cl-mark">{#if line.tier === 'high' || line.tier === 'sensitive'}<Glyph name="warn" size={14} />{/if}</span>
          <div class="cl-text">
            <div class="cl-words">{words(line)}{#if optional(line) && !gone}<span class="tag">{t(flat || given(line) ? 'plugin.optional' : 'plugin.optional_off')}</span>{/if}</div>
            {#if line.hosts.length}
              <div class="cl-hosts" data-selectable>
                {#each line.hosts as host (host)}<div>{host.startsWith('*.') ? t('plugin.host_under', { host: host.slice(2) }) : host}</div>{/each}
              </div>
            {/if}
            {#if !gone && reasonWords(of, locale(), line.reason)}<div class="cl-reason">{t('plugin.reason', { reason: reasonWords(of, locale(), line.reason) })}</div>{/if}
          </div>
        </div>
      </li>
    {/each}
  </ul>
{/each}

<style>
  .cl-group {
    margin: 0 0 4px;
    color: var(--fg3);
    font-size: 12.5px;
  }

  .cl {
    margin: 0 0 12px;
    padding: 4px 12px;
    list-style: none;
    border-radius: var(--r1);
    background: var(--card);
    font-size: 13px;
    line-height: 1.45;
  }

  .cl li {
    padding: 6px 0;
  }

  .cl-line {
    display: flex;
    gap: 8px;
  }

  /* The lines without a mark keep its place: their words stand in one column. */
  .cl-mark {
    flex: none;
    width: 14px;
    padding-top: 2px;
    color: var(--fg2);
  }

  li.high .cl-mark {
    color: var(--warn);
  }

  .cl-text {
    flex: 1;
    min-width: 0;
  }

  .cl-words {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
    color: var(--fg);
  }

  .cl.gone .cl-words {
    color: var(--fg3);
    text-decoration: line-through;
  }

  li.high .cl-words {
    color: var(--warn);
  }

  .cl-hosts {
    color: var(--fg2);
    overflow-wrap: anywhere;
  }

  .cl-reason {
    color: var(--fg3);
    font-size: 12.5px;
    overflow-wrap: anywhere;
  }
</style>
