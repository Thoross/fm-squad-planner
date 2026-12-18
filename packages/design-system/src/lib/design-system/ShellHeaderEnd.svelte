<!-- The shell header's end: the theme switch, the Save menu and the account
     button, pushed to the right. On a phone it takes a row of its own, between
     the context line and the nav, as Figma's phone header does. It wraps
     within itself, so a long undo label never makes a phone page scroll
     sideways. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<div
  data-slot="shell-header-end"
  class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 max-md:basis-full max-md:gap-y-5"
>
  {@render children?.()}
</div>
