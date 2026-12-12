<!-- The wage budget tracker (design note): the active club's wage bill against
     the active season's budget, with headroom or overspend. The bill is the
     current squad's, and the squad has no history, so a past season picked in
     the season picker shows its budget alone. The picker and the loaned-out
     toggle are local to the screen: neither is in the URL or stored, and both
     reset when the screen is left (ADR 0009 §4). -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { wageBill } from './wage-bill.ts'
  import { headroomText, unwagedText, wageText } from './wage-text.ts'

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

  let includeLoanedOut = $state(true)

  const players = $derived(document.players.filter((p) => p.club_id === active!.club_id))
  const names = $derived(new Map(players.map((p) => [p.id, p.name])))
  const namesOf = (ids: readonly string[]) => ids.map((id) => names.get(id)!).join(', ')

  /** The bill, measured against the active season only. */
  const bill = $derived(
    past || players.length === 0 ? null : wageBill(players, active!, { includeLoanedOut }),
  )
</script>

{#if season === null}
  <p class="text-muted-foreground">The club has no active season, so there is no budget to show.</p>
{:else}
  <div class="mb-4 flex flex-wrap items-end gap-4">
    <div class="w-40">
      <Select
        id="season"
        label="Season"
        options={seasonOptions}
        required
        bind:value={() => season.id, (key) => (picked = key!)}
      />
    </div>
    {#if past}
      <p class="pb-1.5 text-sm font-medium text-muted-foreground">
        {`Viewing ${season.label}, a past season`}
      </p>
    {/if}
  </div>

  <Card.Root class="max-w-xl">
    <Card.Content class="grid gap-4">
      <!-- The answer first, and largest; the figures it comes from below it. -->
      {#if bill && bill.headroom !== null}
        {@const over = Math.round(bill.headroom) < 0}
        <div
          class={[
            'flex items-baseline gap-2 text-xl font-semibold',
            over ? 'text-destructive' : 'text-foreground',
          ]}
        >
          <span aria-hidden="true">{over ? '✕' : '✓'}</span>
          <p data-status={over ? 'over' : 'ok'}>{headroomText(bill.headroom, bill.period)}</p>
        </div>
      {/if}
      {#if !past && players.length === 0}
        <p class="text-sm text-muted-foreground">
          Nobody is in the squad yet, so there is no wage bill.
        </p>
      {/if}
      <dl class="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-2">
        {#if bill}
          <dt id="wage-bill-term" class="text-sm text-muted-foreground">Wage bill</dt>
          <dd aria-labelledby="wage-bill-term" class="text-lg font-semibold tabular-nums">
            {wageText(bill.total, bill.period)}
          </dd>
        {/if}
        {#if season.wage_budget !== null && season.wage_budget_period !== null}
          <dt id="wage-budget-term" class="text-sm text-muted-foreground">Wage budget</dt>
          <dd aria-labelledby="wage-budget-term" class="text-lg font-semibold tabular-nums">
            {wageText(season.wage_budget, season.wage_budget_period)}
          </dd>
        {/if}
      </dl>

      {#if season.wage_budget === null}
        <p class="text-sm">
          <span>{`No wage budget is set for ${season.label}.`}</span>
          <a href={resolve('/(app)/settings')} class="underline">Set one in season settings</a>
        </p>
      {/if}

      {#if bill}
        {@const unwaged = unwagedText(bill.unwaged.length)}
        {#if unwaged}
          <p class="text-sm text-muted-foreground">
            <span>{unwaged}</span>
            <span>{`(${namesOf(bill.unwaged)})`}</span>
          </p>
        {/if}

        <Field.Field orientation="horizontal" class="items-start">
          <Checkbox
            id="include-loaned-out"
            bind:checked={includeLoanedOut}
            aria-describedby="include-loaned-out-text"
          />
          <Field.Content>
            <Field.Label for="include-loaned-out">Include loaned-out players</Field.Label>
            <Field.Description id="include-loaned-out-text">
              {bill.loaned_out.length === 0
                ? 'No players are loaned out'
                : `${bill.loaned_out.length} loaned out: ${namesOf(bill.loaned_out)}`}
            </Field.Description>
          </Field.Content>
        </Field.Field>
      {/if}
    </Card.Content>
  </Card.Root>
{/if}
