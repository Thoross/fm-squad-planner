<!-- The one select's country variant (ADR 0005 §3, ADR 0013): every nation in
     the catalogue, found by name or alias (`Holland`, `USA`), each led by its
     flag. Binds the nation's code. -->
<script lang="ts" module>
  import { NATIONS, type NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import type { SelectOption } from './select-filter.ts'

  // The aliases are searched and never shown (ADR 0013 §2).
  const OPTIONS: readonly SelectOption[] = NATIONS.map((nation) => ({
    key: nation.code,
    label: nation.name,
    search: nation.aliases.join(' '),
  }))
</script>

<script lang="ts">
  import Flag from './Flag.svelte'
  import type { ErrorState } from './error-state.ts'
  import Select from './Select.svelte'

  let {
    id,
    label,
    value = $bindable(null),
    ...errorState
  }: ErrorState & {
    id: string
    label: string
    /** The picked nation's code. */
    value?: NationCode | null
  } = $props()
</script>

<Select {id} {label} options={OPTIONS} bind:value {...errorState}>
  {#snippet lead(option)}<Flag code={option.key} decorative />{/snippet}
</Select>
