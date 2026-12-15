<!-- A player's registration tags (ADR 0024 §3), wherever the player is listed:
     the design system's Tag, short text with its full meaning as its
     accessible name and its tooltip, coloured by what it means. Information only; `/squad` answers an
     unknown foreign status in place instead (§4). -->
<script lang="ts">
  import { Tag } from '@thoross/fm-squad-planner-design-system'
  import { TAG_TONE, type Tag as PlayerTag } from './tags.ts'

  let { tags }: { tags: readonly PlayerTag[] } = $props()
</script>

{#each tags as tag (tag.kind)}
  <Tag text={tag.text} meaning={tag.meaning} tone={TAG_TONE[tag.kind]} />
{/each}
