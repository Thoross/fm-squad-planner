<!-- Season settings (ADR 0024 §1): the league, the registration limits and
     toggles, and the wage budget, with the registration counter's live counts
     beside the rules that produce them. The season picker is local to the
     screen (ADR 0009 §4): it starts on the active season, isn't in the URL or
     stored, and resets when the screen is left. A past season stays editable
     but shows no counts, because the squad has no history (ADR 0021 §3). -->
<script lang="ts">
  import {
    WAGE_PERIODS,
    type Player,
    type Season,
    type WagePeriod,
  } from '@thoross/fm-squad-planner-shared'
  import * as Card from '#lib/components/ui/card/index.ts'
  import { Checkbox } from '#lib/components/ui/checkbox/index.ts'
  import * as Field from '#lib/components/ui/field/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import { describedBy, type ErrorState } from '#lib/design-system/error-state.ts'
  import Select from '#lib/design-system/Select.svelte'
  import FormField from '#lib/players/FormField.svelte'
  import {
    COUNTS_AS_FOREIGN_OPTIONS,
    COUNTS_AS_FOREIGN_STORED,
    type CountsAsForeign,
  } from '#lib/players/draft.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { LIMITS, TOGGLES, exemptionText, liveCount, toggleText } from './season-fields.ts'
  import { seasonSettingsRequests } from './season-settings-request.svelte.ts'

  const NUMBER_INPUT =
    'w-24 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

  const PERIOD_LABELS: Record<WagePeriod, string> = { per_week: 'Per week', per_annum: 'Per annum' }
  const periods = WAGE_PERIODS.map((key) => ({ key, label: PERIOD_LABELS[key] }))

  // Everything below the season is read only while one is shown, so the save,
  // the club and its active season are there.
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
  /** The counter measures the active season only (ADR 0021 §3). */
  const counted = $derived(past ? null : activeSave.registration)

  const players = $derived(new Map(document.players.map((p) => [p.id, p])))
  const nameOf = (id: string) => players.get(id)!.name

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

  // The registration row was followed: back to the active season.
  $effect.pre(() => {
    void seasonSettingsRequests.count
    picked = null
    errors = {}
  })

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

  function answerForeign(player: Player, key: CountsAsForeign): void {
    const counts_as_foreign = COUNTS_AS_FOREIGN_STORED[key]
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...player, counts_as_foreign } }])
  }

  /** The names a toggle exempts, as the counter reports them. */
  function exemptedBy(reason: (typeof TOGGLES)[number]['reason']): string[] {
    return counted!.exempt.filter((e) => e.reasons.includes(reason)).map((e) => nameOf(e.player_id))
  }
</script>

{#snippet numberInput(
  inputId: string,
  label: string,
  value: number | null,
  set: (value: number | null) => void,
  errorState: ErrorState,
  description?: string,
)}
  <Field.Label for={inputId}>{label}</Field.Label>
  <Input
    id={inputId}
    type="number"
    min="0"
    step="1"
    class={NUMBER_INPUT}
    bind:value={() => value, set}
    {...errorState}
    aria-describedby={describedBy(errorState['aria-describedby'], description)}
  />
{/snippet}

{#if season}
  <section id="season-settings" aria-labelledby="season-settings-title" class="mt-8">
    <h2 id="season-settings-title" class="mb-4 font-heading text-xl">Season settings</h2>

    <div class="mb-4 flex flex-wrap items-end gap-4">
      <div class="w-40">
        <Select
          id="season"
          label="Season"
          options={seasonOptions}
          required
          bind:value={() => season.id, (key) => pick(key!)}
        />
      </div>
      {#if past}
        <p class="pb-1.5 text-sm font-medium text-muted-foreground">
          {`Viewing ${season.label}, a past season`}
        </p>
      {/if}
    </div>

    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <!-- The card lets a select's list overflow its edge: the budget period,
           its last control, opens past the card's foot. -->
      <Card.Root class="overflow-visible">
        <Card.Content>
          <Field.Group>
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

            <Field.Set>
              <Field.Legend>Limits</Field.Legend>
              <Field.Description>Blank means no limit.</Field.Description>
              {#each LIMITS as limit (limit.field)}
                {@const countId = `${limit.field}-count`}
                <FormField field={limit.field} errors={errors[limit.field] ?? []}>
                  {#snippet children(errorState)}
                    <div class="grid grid-cols-[10rem_auto_1fr] items-center gap-x-3 gap-y-1">
                      {@render numberInput(
                        limit.field,
                        limit.label,
                        season[limit.field],
                        (value) => update(limit.field, { [limit.field]: value }),
                        errorState,
                        counted ? countId : undefined,
                      )}
                      {#if counted}
                        {@const c = counted[limit.key]}
                        <span
                          id={countId}
                          class={[
                            'text-sm',
                            c.status === 'over' || c.status === 'under'
                              ? 'font-semibold text-destructive'
                              : 'text-muted-foreground',
                          ]}
                          data-status={c.status}>{liveCount(limit, c)}</span
                        >
                      {/if}
                    </div>
                  {/snippet}
                </FormField>
              {/each}
            </Field.Set>

            <Field.Set>
              <Field.Legend>Who counts</Field.Legend>
              {#each TOGGLES as toggle (toggle.field)}
                {@const textId = `${toggle.field}-text`}
                <Field.Field orientation="horizontal" class="items-start">
                  <Checkbox
                    id={toggle.field}
                    bind:checked={
                      () => season[toggle.field],
                      (on) => update(toggle.field, { [toggle.field]: on })
                    }
                    aria-describedby={counted ? textId : undefined}
                  />
                  <Field.Content>
                    <Field.Label for={toggle.field}>{toggle.label}</Field.Label>
                    {#if counted}
                      <Field.Description id={textId}>
                        {toggleText(season[toggle.field], exemptedBy(toggle.reason))}
                      </Field.Description>
                    {/if}
                  </Field.Content>
                </Field.Field>
              {/each}
            </Field.Set>

            <FormField field="wage_budget" errors={errors.wage_budget ?? []}>
              {#snippet children(errorState)}
                <div class="flex flex-wrap items-end gap-4">
                  <div class="grid gap-2">
                    {@render numberInput(
                      'wage_budget',
                      'Wage budget',
                      season.wage_budget,
                      setBudget,
                      errorState,
                    )}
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
          </Field.Group>
        </Card.Content>
      </Card.Root>

      {#if counted}
        <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <section aria-labelledby="registered-title">
            <h3 id="registered-title" class="mb-2 font-heading text-md">
              {`Registered (${counted.registered.length})`}
            </h3>
            <ul aria-labelledby="registered-title" class="grid gap-1.5 text-sm">
              {#each counted.registered as id (id)}
                {@const player = players.get(id)!}
                <li class="flex flex-wrap items-center gap-2">
                  <span>{player.name}</span>
                  {#if counted.unknown_age_counted.includes(id)}
                    <span
                      class="rounded border border-dashed border-input px-1 text-xs text-muted-foreground"
                      title="Counted because the age is unknown">age?</span
                    >
                  {/if}
                  {#if player.counts_as_foreign === null}
                    <div class="w-32">
                      <Select
                        id={`foreign-${id}`}
                        label={`${player.name} counts as foreign`}
                        hideLabel
                        options={COUNTS_AS_FOREIGN_OPTIONS}
                        required
                        bind:value={
                          () => 'unknown', (key) => answerForeign(player, key as CountsAsForeign)
                        }
                      />
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>

          <section aria-labelledby="exempt-title">
            <h3 id="exempt-title" class="mb-2 font-heading text-md">
              {`Exempt (${counted.exempt.length})`}
            </h3>
            <ul aria-labelledby="exempt-title" class="grid gap-1.5 text-sm">
              {#each counted.exempt as exemption (exemption.player_id)}
                <li>
                  <span>{nameOf(exemption.player_id)}</span>
                  <span class="text-muted-foreground"
                    >{`— ${exemptionText(exemption.reasons)}`}</span
                  >
                </li>
              {/each}
            </ul>
          </section>
        </div>
      {/if}
    </div>
  </section>
{/if}
