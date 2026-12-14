<script lang="ts">
  /// One `fp-card`: in a shelf or a grid a picture over two lines, in a list a row. It is given its size
  /// and says it to its caption in px (KNOWN-ISSUES 60).
  import type { Cells } from './cards';
  import { Glyph } from './glyph';
  import Picture from './Picture.svelte';
  import type { TagProps } from './schema';
  import type { Surface } from './surface.svelte';
  import type { UiNode } from './tree.svelte';

  interface Props {
    node: UiNode;
    surface: Surface;
    cells: Cells;
    row?: boolean;
    /// Where it stands in its box.
    x: number;
    y: number;
    index: number;
    /// One card of a grid takes the Tab key, and the arrows go on from it.
    tab?: boolean;
  }

  let { node, surface, cells, row = false, x, y, index, tab = true }: Props = $props();

  const p = $derived(node.props as TagProps<'fp-card'>);
  const done = $derived(p.watched ? 1 : (p.progress ?? 0));
</script>

<div
  class="pcard"
  class:row
  role="listitem"
  data-card
  style="--w: {cells.width}px; width: {cells.width}px; height: {cells.height}px; left: {x}px; top: {y}px"
>
  <button
    class="pcard-open card-open"
    data-at={index}
    tabindex={tab ? 0 : -1}
    disabled={p.disabled}
    aria-label={[p.title, p.subtitle, p.badge].filter(Boolean).join(', ')}
    onclick={() => surface.fire(node, 'press')}
  >
    <span class="pcard-pic" style="width: {cells.picture.width}px; height: {cells.picture.height}px">
      <Picture src={surface.pictureAt(p.image)} width={cells.picture.width} height={cells.picture.height} name={row ? '' : p.title} />
      {#if p.badge}<span class="pcard-badge">{p.badge}</span>{/if}
      {#if p.watched}<span class="pcard-seen"><Glyph name="check" size={13} /></span>{/if}
      {#if done > 0 && !p.watched}
        <span class="pcard-bar"><span style="width: {Math.max(2, done * 100)}%"></span></span>
      {/if}
    </span>
    <span class="pcard-text">
      <span class="pcard-title">{p.title ?? ''}</span>
      {#if p.subtitle}<span class="pcard-sub">{p.subtitle}</span>{/if}
      {#if row && p.text}<span class="pcard-more">{p.text}</span>{/if}
    </span>
  </button>
</div>

<style>
  .pcard {
    position: absolute;
  }

  .pcard-open {
    display: block;
    width: var(--w);
    border-radius: var(--r1);
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .pcard-open:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .pcard-pic {
    position: relative;
    display: block;
    flex: none;
    border-radius: var(--r1);
  }

  .pcard-open:hover:not(:disabled) .pcard-pic {
    box-shadow: 0 0 0 2px var(--line-hi);
  }

  .pcard-text {
    display: block;
    width: var(--w);
    margin-top: 6px;
  }

  .pcard-title,
  .pcard-sub {
    display: block;
    width: var(--w);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pcard-title {
    color: var(--fg);
    font-size: 13.5px;
    line-height: 20px;
    font-weight: 500;
  }

  .pcard-sub {
    color: var(--fg3);
    font-size: 13px;
    line-height: 17px;
  }

  .pcard-badge {
    position: absolute;
    left: 6px;
    top: 6px;
    padding: 2px 6px;
    border-radius: 5px;
    background: rgba(0, 0, 0, 0.72);
    color: #d6d6de;
    font-size: 11px;
    line-height: 14px;
  }

  .pcard-seen {
    position: absolute;
    right: 6px;
    top: 6px;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.72);
    color: #ffffff;
  }

  /* As the home screen's: dark enough over any picture for every accent. */
  .pcard-bar {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 7px;
    height: 3px;
    overflow: hidden;
    border-radius: 1px;
    background: rgba(0, 0, 0, 0.8);
  }

  .pcard-bar span {
    display: block;
    height: 100%;
    background: var(--accent-rest);
  }

  /* A row: 8 around the picture, the words beside it. */
  .pcard.row .pcard-open {
    display: flex;
    align-items: center;
    gap: 14px;
    height: 100%;
    padding: 8px;
  }

  .pcard.row .pcard-open:hover:not(:disabled) {
    background: var(--card-hover);
  }

  .pcard.row .pcard-open:hover:not(:disabled) .pcard-pic {
    box-shadow: none;
  }

  .pcard.row .pcard-text {
    flex: 1;
    width: auto;
    min-width: 0;
    margin: 0;
  }

  .pcard.row .pcard-title,
  .pcard.row .pcard-sub {
    width: auto;
  }

  .pcard-more {
    display: -webkit-box;
    max-height: 34px;
    margin-top: 1px;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    color: var(--fg2);
    font-size: 12.5px;
    line-height: 17px;
  }
</style>
