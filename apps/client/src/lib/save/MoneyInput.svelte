<!-- A money input: the design system's input group with the save's currency
     symbol before the figure, and `trailing` (such as `p/w`) after it. The
     symbol is no part of the value or the field's name, so give the input
     its own label. `class` sizes the box; every other prop goes to the
     input. -->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import * as InputGroup from '@thoross/fm-squad-planner-design-system/ui/input-group'
  import { currencySymbol } from './currency.ts'

  let {
    value = $bindable(),
    currency,
    trailing,
    class: className,
    ...props
  }: Omit<HTMLInputAttributes, 'type' | 'class' | 'files'> & {
    type?: 'number' | 'text'
    /** The save's display currency. */
    currency: string
    /** Text after the figure, such as `p/w`. */
    trailing?: string
    class?: string
  } = $props()
</script>

<InputGroup.Root class={className}>
  <InputGroup.Input
    class="[appearance:textfield] tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
    bind:value
    {...props}
  />
  <InputGroup.Addon><InputGroup.Text>{currencySymbol(currency)}</InputGroup.Text></InputGroup.Addon>
  {#if trailing}
    <InputGroup.Addon align="inline-end">
      <InputGroup.Text>{trailing}</InputGroup.Text>
    </InputGroup.Addon>
  {/if}
</InputGroup.Root>
