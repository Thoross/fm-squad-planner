<!-- The one select inside a form, between two other controls, under a parent
     that counts the Escapes and submits reaching it. -->
<script lang="ts" module>
  export interface SelectEvents {
    changes: (string | null)[]
    created: string[]
    parentEscapes: number
    submits: number
  }
</script>

<script lang="ts">
  import Select from '#lib/design-system/Select.svelte'
  import type { SelectOption } from '#lib/design-system/select-filter.ts'

  let {
    options,
    value = null,
    required = false,
    withCreate = false,
    hideLabel = false,
    disabled = false,
    events,
  }: {
    options: SelectOption[]
    value?: string | null
    required?: boolean
    withCreate?: boolean
    hideLabel?: boolean
    disabled?: boolean
    events: SelectEvents
  } = $props()

  // svelte-ignore state_referenced_locally
  let picked = $state(value)
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div onkeydown={(event) => event.key === 'Escape' && events.parentEscapes++}>
  <form
    onsubmit={(event) => {
      event.preventDefault()
      events.submits++
    }}
  >
    <input aria-label="Before" />
    <Select
      id="player"
      label="Player"
      {options}
      {required}
      {hideLabel}
      {disabled}
      bind:value={() => picked, (key) => (events.changes.push(key), (picked = key))}
      create={withCreate ? (typed) => events.created.push(typed) : undefined}
    >
      {#snippet lead(option)}{option.key === 'p0' ? '◆' : ''}{/snippet}
    </Select>
    <input aria-label="After" />
  </form>
  <output data-testid="value">{picked ?? 'null'}</output>
</div>
