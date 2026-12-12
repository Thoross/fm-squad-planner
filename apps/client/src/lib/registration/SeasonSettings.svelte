<!-- Season settings (ADR 0024 §1): the league, the registration limits and
     toggles, and the wage budget, with the registration counter's live counts
     beside the rules that produce them. The season picker is local to the
     screen (ADR 0009 §4): it starts on the active season, isn't in the URL or
     stored, and resets when the screen is left. A past season stays editable
     but shows no counts, because the squad has no history (ADR 0021 §3).
     Each group is a SettingsSection under the one Season settings heading, so
     the season picker visibly governs everything below it. -->
<script lang="ts">
  import { WAGE_PERIOD_LABELS } from '#lib/players/draft.ts'
  import {
    WAGE_PERIODS,
    type Player,
    type Season,
    type WagePeriod,
  } from '@thoross/fm-squad-planner-shared'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { LimitField, Select, SettingsSection } from '@thoross/fm-squad-planner-design-system'
  import FormField from '#lib/players/FormField.svelte'
  import {
    COUNTS_AS_FOREIGN_OPTIONS,
    COUNTS_AS_FOREIGN_STORED,
    type CountsAsForeign,
  } from '#lib/players/draft.ts'
  import { untrack } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import * as RadioGroup from '@thoross/fm-squad-planner-design-system/ui/radio-group'
  import { Label } from '@thoross/fm-squad-planner-design-system/ui/label'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import RegistrationTags from './RegistrationTags.svelte'
  import { playerTags } from './tags.ts'
  import { LIMITS, TOGGLES, exemptionText, liveCount, toggleText } from './season-fields.ts'
  import { seasonSettingsRequests } from './season-settings-request.svelte.ts'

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

  /** Registered players whose foreign status was unknown when they were first shown here.
      Each keeps its radio group for the rest of the visit: arrow keys answer as they move,
      so a group that gave way on the first answer would vanish mid-step. */
  const asking = new SvelteSet<string>()
  $effect.pre(() => {
    // `counted` reads the picked season, which isn't there without a save.
    if (!season) {
      return
    }
    const unknown = (counted?.registered ?? []).filter(
      (id) => players.get(id)?.counts_as_foreign === null,
    )
    untrack(() => unknown.forEach((id) => asking.add(id)))
  })

  /** The radio a stored status picks. */
  function foreignKey(player: Player): CountsAsForeign {
    return player.counts_as_foreign === null ? 'unknown' : player.counts_as_foreign ? 'yes' : 'no'
  }

  /** Answer in place, including back to unknown. */
  function answerForeign(player: Player, key: CountsAsForeign): void {
    const counts_as_foreign = COUNTS_AS_FOREIGN_STORED[key]
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...player, counts_as_foreign } }])
  }

  /** Registered players whose foreign status is still unknown. Read only where `counted` is. */
  const unknownForeign = $derived(
    counted!.registered.filter((id) => players.get(id)!.counts_as_foreign === null).length,
  )

  /** The names a toggle exempts, as the counter reports them. */
  function exemptedBy(reason: (typeof TOGGLES)[number]['reason']): string[] {
    return counted!.exempt.filter((e) => e.reasons.includes(reason)).map((e) => nameOf(e.player_id))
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
          Each season keeps its own league, limits and budget, so past seasons keep the rules they
          were played under.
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
        <p class="text-sm text-muted-foreground">
          Its rules stay editable. Counts show for the active season only.
        </p>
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
      id="season-limits"
      level={3}
      title="Registration limits"
      description="Blank means no limit. Squad, foreign and homegrown count the registered squad; the loan caps count everyone."
    >
      <div class="grid gap-3">
        {#each LIMITS as limit (limit.field)}
          {@const c = counted?.[limit.key]}
          <FormField field={limit.field} errors={errors[limit.field] ?? []}>
            {#snippet children(errorState)}
              <LimitField
                id={limit.field}
                label={limit.label}
                bind:value={
                  () => season[limit.field],
                  (value) => update(limit.field, { [limit.field]: value })
                }
                count={c ? liveCount(limit, c) : undefined}
                status={c?.status}
                {...errorState}
              />
            {/snippet}
          </FormField>
        {/each}
      </div>
    </SettingsSection>

    <SettingsSection
      id="season-who-counts"
      level={3}
      title="Who counts"
      description="Untick a group to leave it out of the registered squad. The loan caps count everyone."
    >
      <Field.Set>
        <Field.Legend class="sr-only">Who counts</Field.Legend>
        <div class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {#each TOGGLES as toggle (toggle.field)}
            {@const textId = `${toggle.field}-text`}
            {@const on = season[toggle.field]}
            <Field.Field orientation="horizontal" class="items-start">
              <Checkbox
                id={toggle.field}
                bind:checked={
                  () => season[toggle.field],
                  (checked) => update(toggle.field, { [toggle.field]: checked })
                }
                aria-describedby={counted && !on ? textId : undefined}
              />
              <Field.Content>
                <Field.Label for={toggle.field}>{toggle.label}</Field.Label>
                {#if counted && !on}
                  <Field.Description id={textId}>
                    {toggleText(on, exemptedBy(toggle.reason))}
                  </Field.Description>
                {/if}
              </Field.Content>
            </Field.Field>
          {/each}
        </div>
      </Field.Set>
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
    {#if counted}
      <SettingsSection
        id="season-squad"
        level={3}
        title="Registered squad"
        description="Who the limits count this season, and who the toggles leave out."
      >
        <div class="grid gap-8">
          <section aria-labelledby="registered-title" class="grid content-start gap-2">
            <h4 id="registered-title" class="text-sm font-semibold">
              {`Registered (${counted.registered.length})`}
            </h4>
            {#if unknownForeign > 0}
              <p class="text-sm text-muted-foreground">
                {`Foreign status is unknown for ${unknownForeign} ${unknownForeign === 1 ? 'player' : 'players'}, so the foreign count is a maybe. Answer as FM shows it.`}
              </p>
            {/if}
            <ul aria-labelledby="registered-title" class="grid gap-x-6 text-sm sm:grid-cols-2">
              {#each counted.registered as id (id)}
                {@const player = players.get(id)!}
                <li
                  class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border py-1"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="truncate">{player.name}</span>
                    <!-- While the radios are shown they are the foreign status, so its tag isn't. -->
                    <RegistrationTags
                      tags={playerTags(counted, player).filter(
                        (t) =>
                          !asking.has(id) || (t.kind !== 'foreign' && t.kind !== 'foreign_unknown'),
                      )}
                    />
                  </span>
                  {#if asking.has(id)}
                    <RadioGroup.Root
                      orientation="horizontal"
                      aria-label={`${player.name} counts as foreign`}
                      class="flex w-auto shrink-0 items-center gap-3"
                      bind:value={
                        () => foreignKey(player),
                        (key) => answerForeign(player, key as CountsAsForeign)
                      }
                    >
                      {#each COUNTS_AS_FOREIGN_OPTIONS as option (option.key)}
                        {@const radioId = `foreign-${id}-${option.key}`}
                        <span class="flex items-center gap-1.5">
                          <RadioGroup.Item id={radioId} value={option.key} />
                          <Label for={radioId} class="font-normal">{option.label}</Label>
                        </span>
                      {/each}
                    </RadioGroup.Root>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>

          <section aria-labelledby="exempt-title" class="grid content-start gap-2">
            <h4 id="exempt-title" class="text-sm font-semibold">
              {`Exempt (${counted.exempt.length})`}
            </h4>
            {#if counted.exempt.length === 0}
              <p class="text-sm text-muted-foreground">
                Nobody is exempt. Untick a group under Who counts to leave it out.
              </p>
            {:else}
              <ul aria-labelledby="exempt-title" class="grid text-sm">
                {#each counted.exempt as exemption (exemption.player_id)}
                  <li class="grid min-h-10 content-center border-b border-border py-1">
                    <span>{nameOf(exemption.player_id)}<span class="sr-only">:</span></span>
                    <span class="text-xs text-muted-foreground">
                      {exemptionText(exemption.reasons)}
                    </span>
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        </div>
      </SettingsSection>
    {/if}
  </section>
{/if}
