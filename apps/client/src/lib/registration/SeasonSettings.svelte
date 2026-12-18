<!-- Season settings (ADR 0024 §1): the league and the wage budget. The
     registration limits and toggles have their own screen (RegistrationSettings).
     The season picker is local to the screen (ADR 0009 §4): it starts on the
     active season, isn't in the URL or stored, and resets when the screen is
     left. A past season stays editable. Each group is a SettingsSection under
     the one Season settings heading, so the season picker visibly governs
     everything below it. -->
<script lang="ts">
  import { WAGE_PERIOD_LABELS } from '#lib/players/draft.ts'
  import { WAGE_PERIODS, type Season, type WagePeriod } from '@thoross/fm-squad-planner-shared'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Select, SettingsSection } from '@thoross/fm-squad-planner-design-system'
  import FormField from '#lib/players/FormField.svelte'
  import { activeSave } from '#lib/save/active-save.svelte.ts'

  const NUMBER_INPUT =
    'w-32 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

  const periods = WAGE_PERIODS.map((key) => ({ key, label: WAGE_PERIOD_LABELS[key] }))

  // Everything below the season is read only while one is shown, so the save,
  // the club and its active season are there.
  /* jscpd:ignore-start */
  const active = $derived(activeSave.activeSeason)
  const document = $derived(activeSave.current!.document)

  // Newest first: the active season, then the ones before it.
  const seasons = $derived(
    document.seasons
      .filter((s) => s.club_id === active!.club_id)
      .sort((a, b) => b.start_date.localeCompare(a.start_date)),
  )
  const seasonOptions = $derived(seasons.map((s) => ({ key: s.id, label: s.label })))

  /** The picked season's id; `null` follows the active season. */
  let picked: string | null = $state(null)
  const season = $derived(active && (seasons.find((s) => s.id === picked) ?? active))
  const past = $derived(season!.id !== active!.id)
  /* jscpd:ignore-end */

  /** The period a budget is entered in, kept while there is no budget to hold it. */
  let chosenPeriod: WagePeriod = $state('per_week')
  const period = $derived(season!.wage_budget_period ?? chosenPeriod)

  /** Each field's refusal, until its next change. */
  let errors: Record<string, readonly string[]> = $state({})

  /** One change to the picked season. A refused one keeps its messages under the field. */
  function update(field: string, change: Partial<Season>): void {
    const result = activeSave.edit([
      { op: 'update', entity: 'season', row: { ...season!, ...change } },
    ])
    errors[field] =
      result.ok || result.reason !== 'invalid' ? [] : result.rejections.map((r) => r.message)
  }

  function pick(id: string): void {
    picked = id
    errors = {}
  }

  function setBudget(value: number | null): void {
    chosenPeriod = period
    update('wage_budget', {
      wage_budget: value,
      wage_budget_period: value === null ? null : period,
    })
  }

  function setPeriod(key: WagePeriod): void {
    chosenPeriod = key
    if (season!.wage_budget !== null) {
      update('wage_budget', { wage_budget_period: key })
    }
  }
</script>

{#if season}
  <section
    id="season-settings"
    aria-labelledby="season-settings-title"
    class="border-t border-border pt-6 first:border-t-0 first:pt-0"
  >
    <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pb-6">
      <div class="grid max-w-xl gap-1">
        <h2 id="season-settings-title" class="font-heading text-lg font-semibold">
          Season settings
        </h2>
        <p class="text-sm text-muted-foreground">
          Each season keeps its own league and budget, so past seasons keep what they were played
          under.
        </p>
      </div>
      <div class="w-40">
        <Select
          id="season"
          label="Season"
          options={seasonOptions}
          required
          bind:value={() => season.id, (key) => pick(key!)}
        />
      </div>
    </div>

    {#if past}
      <div
        class="mb-6 grid gap-0.5 rounded-lg border border-dashed border-input bg-muted px-3 py-2"
      >
        <p class="text-sm font-medium">{`Viewing ${season.label}, a past season`}</p>
        <p class="text-sm text-muted-foreground">Its settings stay editable.</p>
      </div>
    {/if}

    <SettingsSection
      id="season-league"
      level={3}
      title="League"
      description="The division this club plays in that season."
    >
      <FormField field="league_name" errors={errors.league_name ?? []}>
        {#snippet children(errorState)}
          <Field.Label for="league">League</Field.Label>
          <Input
            id="league"
            class="max-w-80"
            bind:value={
              () => season.league_name ?? '',
              (text) => update('league_name', { league_name: text === '' ? null : text })
            }
            {...errorState}
          />
        {/snippet}
      </FormField>
    </SettingsSection>

    <SettingsSection
      id="season-budget"
      level={3}
      title="Wage budget"
      description={`What FM gave you for ${season.label}. Advance Season asks for the next one.`}
    >
      <FormField field="wage_budget" errors={errors.wage_budget ?? []}>
        {#snippet children(errorState)}
          <div class="flex flex-wrap items-end gap-4">
            <div class="grid gap-2">
              <Field.Label for="wage_budget">Wage budget</Field.Label>
              <Input
                id="wage_budget"
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                class={NUMBER_INPUT}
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
    </SettingsSection>
  </section>
{/if}
