<script lang="ts">
  /// While a plugin link's package downloads, between the viewer's "Look at it" and the consent sheet.
  /// It cannot be cancelled (the host's download has its own end, `plugins/fetch.rs`), so it has no
  /// button, and nothing of it is a question.
  import Dialog from '$lib/components/Dialog.svelte';
  import { APP_NAME } from '$lib/app-name';
  import { t } from '$lib/i18n.svelte';

  let { host }: { host: string } = $props();
</script>

<Dialog title={t('plugin.link_fetching_title')} variant="link" closeDisabled onclose={() => {}}>
  <div class="fetching">{host ? t('plugin.link_fetching', { host }) : t('plugin.link_fetching_catalog', { app: APP_NAME })}</div>
</Dialog>

<style>
  .fetching {
    color: var(--fg2);
    font-size: 13.5px;
    line-height: 1.45;
  }
</style>
