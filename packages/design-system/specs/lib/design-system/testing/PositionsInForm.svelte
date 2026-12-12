<!-- The positions grid inside a form, with its value bound and shown, and
     submits and Escapes that reach the form reported. -->
<script lang="ts">
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import PositionsGrid from '#lib/design-system/PositionsGrid.svelte'

  let {
    value = [],
    compact = false,
    variant = 'slot-codes',
    onsubmit = () => {},
    onescape = () => {},
  }: {
    value?: SlotCode[]
    compact?: boolean
    variant?: 'slot-codes' | 'base-positions'
    onsubmit?: () => void
    onescape?: () => void
  } = $props()

  // svelte-ignore state_referenced_locally
  let current = $state(value)
  let grid: PositionsGrid
</script>

<!-- Listens for an Escape that escapes the grid, as a modal would. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
  onsubmit={(event) => {
    event.preventDefault()
    onsubmit()
  }}
  onkeydown={(event) => {
    if (event.key === 'Escape') {
      onescape()
    }
  }}
>
  <button type="button">Before</button>
  <PositionsGrid label="Positions" bind:value={current} {compact} {variant} bind:this={grid} />
  <button type="button">After</button>
  <button type="button" onclick={() => grid.focus()}>Focus the grid</button>
  <output data-testid="value">{current.join(' ')}</output>
</form>
