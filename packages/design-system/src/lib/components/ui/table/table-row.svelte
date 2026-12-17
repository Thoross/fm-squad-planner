<script lang="ts">
  import { cn, type WithElementRef } from '#lib/utils.ts'
  import type { HTMLAttributes } from 'svelte/elements'

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLTableRowElement>> = $props()
</script>

<tr
  bind:this={ref}
  data-slot="table-row"
  class={cn(
    'border-b border-border transition-colors hover:bg-muted has-aria-expanded:bg-muted data-[state=selected]:bg-selected data-[state=selected]:shadow-[inset_3px_0_0_var(--accent)]',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</tr>
