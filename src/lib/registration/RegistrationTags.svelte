<!-- A player's registration tags (ADR 0024 §3), wherever the player is listed:
     short text, each with its full meaning as its accessible name and its
     tooltip. Information only; `/squad` answers an unknown foreign status in
     place instead (§4). -->
<script lang="ts">
  import type { Tag } from './tags.ts'

  let { tags }: { tags: readonly Tag[] } = $props()
</script>

{#each tags as tag (tag.kind)}
  <span
    role="img"
    aria-label={tag.meaning}
    title={tag.meaning}
    data-kind={tag.kind}
    class={[
      'rounded inline-block shrink-0 border px-1 font-mono text-xs leading-4 whitespace-nowrap',
      tag.kind === 'exempt' || tag.kind === 'foreign'
        ? 'border-border text-muted-foreground'
        : 'border-border-strong border-dashed text-muted-foreground',
    ]}>{tag.text}</span
  >
{/each}
