<!-- A flat bordered panel with a title strip, as Figma draws the review's
     changes table, its comparison and *Arrives with*. The title's id is
     handed to the content, so a table or list inside is named by it. Not the
     Card primitive: that one is raised and padded, and these are flat. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { title, children }: { title: string; children: Snippet<[titleId: string]> } = $props()

  const id = $props.id()
</script>

<div class="panel">
  <p id="{id}-title" class="title">{title}</p>
  {@render children(`${id}-title`)}
</div>

<style>
  .panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .title {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border);
    font-weight: 600;
  }
  /* The panel's border closes a table; its last row's would double it. */
  .panel :global(tbody tr:last-child) {
    border-bottom: 0;
  }
</style>
