<!-- The wage budget tracker (design note): the active club's wage bill against
     the active season's budget, with what is left or the overspend, then who
     the bill is made of. The bill is the current squad's, and the squad has no
     history, so a past season picked in the season picker shows its budget
     alone. Its budget can be set and edited here, as in season settings.
     The picker and the loaned-out toggle are local to the screen:
     neither is in the URL or stored, and both reset when the screen is left
     (ADR 0009 §4). -->
<script lang="ts">
  import type { Player, WagePeriod } from '@thoross/fm-squad-planner-shared'
  import { resolve } from '$app/paths'
  import { Select, Tag } from '@thoross/fm-squad-planner-design-system'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Progress } from '@thoross/fm-squad-planner-design-system/ui/progress'
  import * as Table from '@thoross/fm-squad-planner-design-system/ui/table'
  import { WAGE_PERIOD_LABELS } from '#lib/players/draft.ts'
  import { formatPositions } from '#lib/positions/notation.ts'
  import { squadOf } from '#lib/players/squad.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { SeasonPicker } from '#lib/season/season-picker.svelte.ts'
  import WageBudgetField from '#lib/season/WageBudgetField.svelte'
  import { moneyText } from '#lib/save/currency.ts'
  import { saleOf } from '#lib/transfers/plan.ts'
  import { wageBill, type BillRow } from './wage-bill.ts'
  import {
    PERIOD_ABBREVIATIONS,
    isOverBudget,
    shareText,
    unwagedText,
    usedPercent,
    usedText,
    wageText,
  } from './wage-text.ts'

  // Everything below the season is read only while one is shown, so the save,
  // the club and its active season are there.
  const picker = new SeasonPicker()
  const season = $derived(picker.season)
  const past = $derived(picker.past)
  const document = $derived(activeSave.current!.document)
  const currency = $derived(document.save.display_currency)

  let includeLoanedOut = $state(true)

  const squad = $derived(squadOf(document, picker.active!.club_id))
  const players = $derived(squad.map((m) => m.player))
  const byId = $derived(new Map(squad.map((m) => [m.player.id, m])))
  const namesOf = (ids: readonly string[]) => ids.map((id) => byId.get(id)!.player.name).join(', ')

  /** The bill, measured against the active season only. */
  const bill = $derived(
    past || players.length === 0 ? null : wageBill(players, season!, { includeLoanedOut }),
  )
  const over = $derived(bill?.headroom != null && isOverBudget(bill.headroom))
  const used = $derived(bill?.budget != null ? usedText(bill.total, bill.budget) : null)

  const selling = (player: Player) => saleOf(document, season!.id, player.id) !== null
</script>

{#snippet figure(
  id: string,
  label: string,
  amount: number,
  period: WagePeriod,
  destructive = false,
)}
  <div class="grid gap-1">
    <dt id={`${id}-term`} class="text-sm text-muted-foreground">{label}</dt>
    <dd
      aria-labelledby={`${id}-term`}
      class={['flex items-baseline gap-1.5', destructive && 'text-destructive']}
    >
      <span class="text-xl font-semibold tabular-nums">{moneyText(amount, currency)}</span>
      <span class="text-sm text-muted-foreground">{PERIOD_ABBREVIATIONS[period]}</span>
      {#if destructive}<span aria-hidden="true">✕</span>{/if}
    </dd>
  </div>
{/snippet}

{#snippet name(player: Player, unwaged: boolean)}
  <span class="inline-flex flex-wrap items-center gap-1.5">
    <span class={['font-medium', unwaged && 'text-muted-foreground']}>{player.name}</span>
    {#if selling(player)}<Tag text="Sell list" meaning="On the sell list" />{/if}
    {#if player.ownership === 'loaned_out'}
      <Tag text="Loaned out" meaning="Loaned out to another club" tone="info" />
    {/if}
  </span>
{/snippet}

{#snippet wage(row: BillRow)}
  {#if row.wage === null}
    <span class="text-muted-foreground">No wage</span>
  {:else}
    {wageText(row.wage, bill!.period, currency)}
  {/if}
{/snippet}

<div class="max-w-5xl">
  <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pb-6">
    <div class="grid gap-1">
      <h1 class="font-heading text-xl font-semibold">Budget</h1>
      <p class="text-sm text-muted-foreground">
        Today’s wage bill against the season’s wage budget.
      </p>
    </div>
    {#if season}
      <div class="w-40">
        <Select
          id="season"
          label="Season"
          options={picker.options}
          required
          bind:value={() => season.id, (key) => (picker.picked = key)}
        />
      </div>
    {/if}
  </div>

  {#if season === null}
    <p class="text-muted-foreground">
      The club has no active season, so there is no budget to show.
    </p>
  {:else}
    {#if past}
      <div
        class="mb-6 grid gap-0.5 rounded-lg border border-dashed border-input bg-muted px-3 py-2"
      >
        <p class="text-sm font-medium">{`Viewing ${season.label}, a past season`}</p>
        <p class="text-sm text-muted-foreground">
          The wage bill is today’s squad, so a past season shows its budget alone.
        </p>
      </div>
    {/if}

    <Card.Root>
      <Card.Content class="grid gap-4">
        {#if !past && players.length === 0}
          <p class="text-sm text-muted-foreground">
            Nobody is in the squad yet, so there is no wage bill.
          </p>
        {/if}

        {#if bill || season.wage_budget !== null}
          <dl class="grid gap-4 sm:grid-cols-3">
            {#if bill}
              {@render figure('wage-bill', 'Wage bill', bill.total, bill.period)}
            {/if}
            {#if season.wage_budget !== null}
              {@render figure(
                'wage-budget',
                past ? `Wage budget for ${season.label}` : 'Wage budget',
                season.wage_budget,
                season.wage_budget_period!,
              )}
            {/if}
            {#if bill && bill.headroom !== null}
              {@render figure(
                'headroom',
                over ? 'Over budget' : 'Left in budget',
                Math.abs(bill.headroom),
                bill.period,
                over,
              )}
            {/if}
          </dl>
        {/if}

        {#if bill && used}
          <div class="grid gap-2">
            <Progress
              value={usedPercent(bill.total, bill.budget!)}
              size="lg"
              tone={over ? 'destructive' : 'default'}
              aria-label="Share of the wage budget used"
            />
            <p class={['text-sm', over ? 'text-destructive' : 'text-muted-foreground']}>{used}</p>
          </div>
        {/if}

        {#if season.wage_budget === null}
          <div class="grid gap-0.5 rounded-lg border border-dashed border-input px-3 py-2">
            <p class="text-sm font-medium">{`No wage budget is set for ${season.label}`}</p>
            <p class="text-sm text-muted-foreground">
              <span>Enter the figure FM shows in club finances.</span>
              <a href={resolve('/(app)/settings')} class="underline">Set one in season settings</a>
            </p>
          </div>
        {/if}

        <!-- The same edit as season settings. A past season's budget is editable here too, as there. -->
        {#key season.id}<WageBudgetField {season} />{/key}

        {#if bill}
          {@const unwaged = unwagedText(bill.unwaged.length)}
          <div class="flex flex-wrap items-start justify-between gap-4 border-t border-border pt-4">
            <Field.Field orientation="horizontal" class="w-auto items-start">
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
                    : `${bill.loaned_out.length} loaned out: ${namesOf(bill.loaned_out)}. Untick if the other club pays their ${bill.loaned_out.length === 1 ? 'wage' : 'wages'}.`}
                </Field.Description>
              </Field.Content>
            </Field.Field>
            {#if unwaged}
              <p class="max-w-sm text-sm text-muted-foreground">
                {`${unwaged}: ${namesOf(bill.unwaged)}.`}
              </p>
            {/if}
          </div>
        {/if}
      </Card.Content>
    </Card.Root>

    {#if bill && bill.rows.length > 0}
      <section class="mt-8 grid gap-3" aria-labelledby="bill-heading">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="bill-heading" class="font-heading text-lg font-semibold">
            Who the bill is made of
          </h2>
          <p class="text-sm text-muted-foreground">
            {`${bill.rows.length} ${bill.rows.length === 1 ? 'player' : 'players'} · highest wage first · ${WAGE_PERIOD_LABELS[bill.period].toLowerCase()}`}
          </p>
        </div>

        <!-- Phone keeps hand-built player cards (decided 2026-12-16); the table is wider than a phone. -->
        <ul class="grid gap-2 sm:hidden">
          {#each bill.rows as row (row.player_id)}
            {@const { player, positions } = byId.get(row.player_id)!}
            <li class="grid gap-1 rounded-xl border border-border bg-card px-3 py-2 text-sm">
              {@render name(player, row.wage === null)}
              <p class="text-muted-foreground">{formatPositions(positions)}</p>
              <p
                class={[
                  'flex justify-between tabular-nums',
                  row.wage === null && 'text-muted-foreground',
                ]}
              >
                <span>{@render wage(row)}</span>
                <span>{shareText(row.share)}</span>
              </p>
            </li>
          {/each}
        </ul>

        <div class="rounded-lg border border-border max-sm:hidden">
          <Table.Root aria-labelledby="bill-heading">
            <Table.Header>
              <Table.Row>
                <Table.Head>Player</Table.Head>
                <Table.Head>Positions</Table.Head>
                <Table.Head class="text-right">Wage</Table.Head>
                <Table.Head>Share of the bill</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {#each bill.rows as row (row.player_id)}
                {@const { player, positions } = byId.get(row.player_id)!}
                <Table.Row>
                  <Table.Cell>{@render name(player, row.wage === null)}</Table.Cell>
                  <Table.Cell>{formatPositions(positions)}</Table.Cell>
                  <Table.Cell class="text-right tabular-nums">{@render wage(row)}</Table.Cell>
                  <Table.Cell class="w-1/3">
                    <div class="flex items-center gap-3">
                      {#if row.share !== null}
                        <Progress
                          value={Math.round(row.share * 1000) / 10}
                          class="max-w-48"
                          aria-label={`${player.name}’s share of the bill`}
                        />
                      {/if}
                      <span
                        class={[
                          'ml-auto tabular-nums',
                          row.share === null && 'text-muted-foreground',
                        ]}
                      >
                        {shareText(row.share)}
                      </span>
                    </div>
                  </Table.Cell>
                </Table.Row>
              {/each}
            </Table.Body>
          </Table.Root>
        </div>
      </section>
    {/if}
  {/if}
</div>
