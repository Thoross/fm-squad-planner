<!--
  Tabs: a row of views over one region (formations, Pitch / Not in this
  formation). One Tab stop, on the selected tab; arrow keys move focus along
  the row and wrap; Enter or Space opens the focused tab (manual activation),
  so moving focus never swaps the view under the user.
-->
<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui'
  import { cn } from '#lib/utils.ts'

  let {
    ref = $bindable(null),
    value = $bindable(''),
    activationMode = 'manual',
    loop = true,
    class: className,
    ...restProps
  }: TabsPrimitive.RootProps = $props()
</script>

<TabsPrimitive.Root
  bind:ref
  bind:value
  {activationMode}
  {loop}
  data-slot="tabs"
  class={cn('flex flex-col gap-3', className)}
  {...restProps}
/>
