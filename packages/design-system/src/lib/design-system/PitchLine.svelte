<!-- One line of a formation on the Pitch, its positions left to right. The
     line is FM's five columns, each split into three tracks, so a position
     spans three tracks and the app can place it a third of a column off its
     column (`style="grid-column: 7 / span 3"` is the centre). A lone ML sits
     on the left flank and a GK in the middle. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<div data-slot="pitch-line" class="grid grid-cols-15 gap-x-4">
  {@render children?.()}
</div>
