<!-- A rating as FM draws it (StarRow). The non-colour channel is the short
     text form, which is the accessible name and shows on hover and focus. -->
<script lang="ts">
  import { ratingDisplay, type Rating } from '#lib/ratings/display.ts'
  import StarRow, { type StarSize } from './StarRow.svelte'

  let { rating, size = 'md' }: { rating: Rating; size?: StarSize } = $props()

  const id = $props.id()
  const shown = $derived(ratingDisplay(rating))
</script>

<!-- Focusable, because focus is how a keyboard user reveals the text form. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<span
  class="rating"
  role="img"
  tabindex="0"
  aria-labelledby="{id}-text"
  aria-describedby="{id}-label"
>
  <StarRow halves={shown.halves} {size} />
  <span class="text" id="{id}-text">{shown.text}</span>
  <span id="{id}-label" hidden>{shown.label}</span>
</span>

<style>
  .rating {
    position: relative;
    display: inline-flex;
    vertical-align: middle;
    border-radius: var(--radius-sm);

    &:hover,
    &:focus {
      & .text {
        visibility: visible;
      }
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }
  .text {
    visibility: hidden;
    position: absolute;
    bottom: calc(100% + var(--space-1));
    left: 50%;
    translate: -50% 0;
    z-index: 1;
    padding: var(--space-0) var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--chrome-bg);
    color: var(--chrome-text);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    white-space: nowrap;
    pointer-events: none;
  }
</style>
