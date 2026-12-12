<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui'
  import { cn } from '#lib/utils.ts'

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: TabsPrimitive.ContentProps = $props()
</script>

<TabsPrimitive.Content
  bind:ref
  data-slot="tabs-content"
  class={cn('outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', className)}
  {...restProps}
/>
