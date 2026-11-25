<!-- One line of a formation on the Pitch, its positions left to right. Each
     position takes a quarter of the pitch's width and the line is centred, so
     a lone goalkeeper or striker sits in the middle. A line of five shares the
     width. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<div
  data-slot="pitch-line"
  class="grid [grid-auto-columns:minmax(0,calc((100%-3*var(--space-4))/4))] grid-flow-col justify-center gap-x-4"
>
  {@render children?.()}
</div>
