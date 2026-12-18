<script lang="ts">
  import { Progress as ProgressPrimitive } from 'bits-ui'
  import { cn, type WithoutChildrenOrChild } from '#lib/utils.ts'

  let {
    ref = $bindable(null),
    class: className,
    max = 100,
    value,
    size = 'default',
    tone = 'default',
    ...restProps
  }: WithoutChildrenOrChild<ProgressPrimitive.RootProps> & {
    size?: 'default' | 'lg'
    tone?: 'default' | 'destructive'
  } = $props()

  // Over budget the meter is full: past max, translateX gets an invalid `--5%` and aria-valuenow leaves its range.
  const shown = $derived(value == null ? value : Math.min(Math.max(value, 0), max))
</script>

<ProgressPrimitive.Root
  bind:ref
  data-slot="progress"
  data-size={size}
  data-tone={tone}
  class={cn(
    'group/progress relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted data-[size=lg]:h-2',
    className,
  )}
  value={shown}
  {max}
  {...restProps}
>
  <div
    data-slot="progress-indicator"
    class="size-full flex-1 bg-primary transition-all group-data-[tone=destructive]/progress:bg-destructive"
    style="transform: translateX(-{100 - (100 * (shown ?? 0)) / (max ?? 1)}%)"
  ></div>
</ProgressPrimitive.Root>
