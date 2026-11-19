<!-- The registration row (ADR 0024 §2): directly under the shell header, a box
     per limit that has a value (Squad always), wrapping rather than scrolling.
     Each box shows its short name over its count and a text marker: `✓`
     passes, `?` is a maybe and is dashed, `✕` is broken and is red, so colour
     is never the only channel. The whole row is one control, a single Tab
     stop that opens season settings on the active season, and its accessible
     name reads every box. Nothing renders without an active season. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import type { Registration } from './registration.ts'
  import { rowBoxes, rowName } from './row.ts'
  import { openSeasonSettings } from './season-settings-request.svelte.ts'

  let { registration }: { registration: Registration | null } = $props()

  /** Season settings' own section of the settings screen. */
  const seasonSettings = `${resolve('/(app)/settings')}#season-settings`
</script>

{#if registration}
  <!-- The path is resolved; the rule can't see through the added fragment. -->
  <!-- eslint-disable svelte/no-navigation-without-resolve -->
  <a
    class="row"
    href={seasonSettings}
    aria-label={rowName(registration)}
    onclick={openSeasonSettings}
  >
    {#each rowBoxes(registration) as box (box.key)}
      <span class="box" data-status={box.status} data-testid={`registration-box-${box.key}`}>
        <span class="label">{box.label}</span>
        <span class="count">{box.marker ? `${box.count} ${box.marker}` : box.count}</span>
      </span>
    {/each}
  </a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
{/if}

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    text-decoration: none;
    outline: none;
  }
  .row:focus-visible {
    box-shadow: inset 0 0 0 3px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .row:hover .box {
    border-color: var(--border-strong);
  }
  .box {
    display: grid;
    min-width: 4.5rem;
    padding: 0 var(--space-2);
    border: 1px solid var(--border);
    border-radius: 0.375rem;
    background: var(--raised);
    line-height: 1.3;
  }
  .label {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .count {
    font-family: var(--font-mono, monospace);
    font-size: 0.875rem;
    font-weight: 600;
  }
  .box[data-status='maybe'] {
    border-style: dashed;
    border-color: var(--border-strong);
  }
  .box[data-status='over'],
  .box[data-status='under'],
  .row:hover .box[data-status='over'],
  .row:hover .box[data-status='under'] {
    border-color: var(--error);
    color: var(--error);
  }
  .box[data-status='over'] .label,
  .box[data-status='under'] .label {
    color: inherit;
  }
</style>
