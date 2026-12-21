<!-- A season's wage budget and its period, as one change to the season each.
     Season settings and the budget screen both edit the budget through it.
     Key it by the season's id, so a refusal doesn't follow the picker. -->
<script lang="ts">
  import { WAGE_PERIOD_LABELS } from '#lib/players/draft.ts'
  import { WAGE_PERIODS, type Season, type WagePeriod } from '@thoross/fm-squad-planner-shared'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import FormField from '#lib/players/FormField.svelte'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import MoneyInput from '#lib/save/MoneyInput.svelte'

  let { season }: { season: Season } = $props()

  const periods = WAGE_PERIODS.map((key) => ({ key, label: WAGE_PERIOD_LABELS[key] }))

  /** The period a budget is entered in, kept while there is no budget to hold it. */
  let chosenPeriod: WagePeriod = $state('per_week')
  const period = $derived(season.wage_budget_period ?? chosenPeriod)

  /** The last change's refusal, until the next change. */
  let errors: readonly string[] = $state([])

  function update(change: Partial<Season>): void {
    const result = activeSave.edit([
      { op: 'update', entity: 'season', row: { ...season, ...change } },
    ])
    errors = result.ok || result.reason !== 'invalid' ? [] : result.rejections.map((r) => r.message)
  }

  function setBudget(value: number | null): void {
    chosenPeriod = period
    update({ wage_budget: value, wage_budget_period: value === null ? null : period })
  }

  function setPeriod(key: WagePeriod): void {
    chosenPeriod = key
    if (season.wage_budget !== null) {
      update({ wage_budget_period: key })
    }
  }
</script>

<FormField field="wage_budget" {errors}>
  {#snippet children(errorState)}
    <div class="flex flex-wrap items-end gap-4">
      <div class="grid gap-2">
        <Field.Label for="wage_budget">Wage budget</Field.Label>
        <MoneyInput
          id="wage_budget"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          currency={activeSave.current!.document.save.display_currency}
          class="w-36"
          bind:value={() => season.wage_budget, setBudget}
          {...errorState}
        />
      </div>
      <div class="w-40">
        <Select
          id="wage_budget_period"
          label="Budget period"
          options={periods}
          required
          bind:value={() => period, (key) => setPeriod(key as WagePeriod)}
        />
      </div>
    </div>
  {/snippet}
</FormField>
