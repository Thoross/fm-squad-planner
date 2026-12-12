<!--
  A tab. The selected one is `text`, semibold, over a 2px `text` underline that
  sits on the list's hairline. Selection is never drawn in the accent, which is
  kept for the focus ring.
-->
<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui'
  import { cn } from '#lib/utils.ts'

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: TabsPrimitive.TriggerProps = $props()
</script>

<TabsPrimitive.Trigger
  bind:ref
  data-slot="tabs-trigger"
  class={cn(
    '-mb-px inline-flex h-9 items-center gap-1.5 rounded-t-md border-b-2 border-transparent px-3 text-base font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border-foreground data-[state=active]:font-semibold data-[state=active]:text-foreground',
    className,
  )}
  {...restProps}
/>
