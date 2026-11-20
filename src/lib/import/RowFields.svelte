<!-- A row's fields in the detail pane (ADR 0016 §4): the create form's controls
     for age, nation, positions on the full pitch grid, current ability with
     *Youth scale*, potential, and the Starting XI slot. Each rejection sits
     under the field that owns it. Every change is handed back as an edit over
     the raw row, which re-validates and re-matches. There is no name field. -->
<script lang="ts">
  import type { Rejection } from '@thoross/fm-squad-planner-shared'
  import { SLOT_CODES } from '@thoross/fm-squad-planner-shared/catalogue'
  import * as Field from '#lib/components/ui/field/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import CurrentAbilityField from '#lib/design-system/CurrentAbilityField.svelte'
  import NationSelect from '#lib/design-system/NationSelect.svelte'
  import PositionsGrid from '#lib/design-system/PositionsGrid.svelte'
  import PotentialField from '#lib/design-system/PotentialField.svelte'
  import Select from '#lib/design-system/Select.svelte'
  import FormField from '#lib/players/FormField.svelte'
  import type { RowEdits } from './propose.ts'
  import { editOf, paneFieldOf, type PaneField, type RowFields } from './row-fields.ts'

  let {
    fields,
    rejections,
    outOfPosition = false,
    onedit,
  }: {
    fields: RowFields
    rejections: readonly Rejection[]
    /** The Starting XI slot isn't one of the row's positions: noted, never rejected. */
    outOfPosition?: boolean
    onedit: (edits: RowEdits) => void
  } = $props()

  const id = $props.id()
  const SLOT_OPTIONS = SLOT_CODES.map((code) => ({ key: code, label: code }))
  /** shadcn's input as a number field, without the browser's stepper arrows. */
  const NUMBER_INPUT =
    '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

  const errorsFor = (field: PaneField) => [
    ...new Set(rejections.filter((r) => paneFieldOf(r) === field).map((r) => r.message)),
  ]

  function set<K extends keyof RowFields>(key: K, next: RowFields[K]): void {
    onedit(editOf(fields, key, next))
  }
</script>

<div class="grid gap-4">
  <h4 class="text-sm font-semibold">The row’s fields</h4>

  <div class="grid gap-4 sm:grid-cols-2">
    <FormField field="age" errors={errorsFor('age')}>
      {#snippet children(errorState)}
        <Field.Label for="{id}-age">Age</Field.Label>
        <Input
          id="{id}-age"
          type="number"
          min="0"
          step="1"
          class={NUMBER_INPUT}
          bind:value={() => fields.age, (age) => set('age', age)}
          {...errorState}
        />
      {/snippet}
    </FormField>

    <FormField field="nationality" errors={errorsFor('nationality')}>
      {#snippet children(errorState)}
        <NationSelect
          id="{id}-nationality"
          label="Nationality"
          bind:value={() => fields.nationality, (nation) => set('nationality', nation)}
          {...errorState}
        />
      {/snippet}
    </FormField>
  </div>

  <!-- Current ability and potential wrap as one block, never split (ADR 0016 §7). -->
  <div class="flex flex-wrap items-start gap-x-8 gap-y-4">
    <FormField
      field="current_ability"
      errors={errorsFor('current_ability')}
      class="w-auto shrink-0"
    >
      {#snippet children(errorState)}
        <CurrentAbilityField
          bind:stars={() => fields.stars, (stars) => set('stars', stars)}
          bind:scale={() => fields.scale, (scale) => set('scale', scale)}
          {...errorState}
        />
      {/snippet}
    </FormField>

    <FormField field="potential" errors={errorsFor('potential')} class="w-auto shrink-0">
      {#snippet children(errorState)}
        <PotentialField
          bind:floor={() => fields.floor, (floor) => set('floor', floor)}
          bind:ceiling={() => fields.ceiling, (ceiling) => set('ceiling', ceiling)}
          {...errorState}
        />
      {/snippet}
    </FormField>
  </div>

  <FormField field="positions" errors={errorsFor('positions')}>
    {#snippet children(errorState)}
      <PositionsGrid
        label="Positions"
        bind:value={() => fields.positions, (positions) => set('positions', positions)}
        {...errorState}
      />
    {/snippet}
  </FormField>

  <FormField field="selected_slot" errors={errorsFor('selected_slot')} class="max-w-xs">
    {#snippet children(errorState)}
      <Select
        id="{id}-selected-slot"
        label="Starting XI slot"
        options={SLOT_OPTIONS}
        bind:value={() => fields.selectedSlot, (slot) => set('selectedSlot', slot as never)}
        {...errorState}
      />
      {#if outOfPosition}
        <p class="text-xs text-muted-foreground" data-testid="out-of-position">
          {`Out of position: ${fields.selectedSlot} isn’t one of this player’s positions. FM allows it, so the pick stands.`}
        </p>
      {/if}
    {/snippet}
  </FormField>
</div>
