<!-- An input group as a money field builds it: an input with text addons. -->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import * as InputGroup from '#lib/components/ui/input-group/index.ts'

  let {
    leading,
    trailing,
    value = $bindable(),
    ...props
  }: Omit<HTMLInputAttributes, 'type' | 'files'> & {
    type?: 'number' | 'text'
    leading?: string
    trailing?: string
  } = $props()
</script>

<InputGroup.Root>
  <InputGroup.Input bind:value {...props} />
  {#if leading}
    <InputGroup.Addon><InputGroup.Text>{leading}</InputGroup.Text></InputGroup.Addon>
  {/if}
  {#if trailing}
    <InputGroup.Addon align="inline-end">
      <InputGroup.Text>{trailing}</InputGroup.Text>
    </InputGroup.Addon>
  {/if}
</InputGroup.Root>
