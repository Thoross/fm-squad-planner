<!-- The shell header's end: the theme switch, the Save menu and the account
     button, pushed to the right. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<div data-slot="shell-header-end" class="ml-auto flex items-center gap-2">
  {@render children?.()}
</div>
