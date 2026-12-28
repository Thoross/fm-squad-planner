<!-- The transfer planner (ADR 0023): a season's plan notes, its sell list and
     its buy list, every cell a live control that writes through the save's
     queue as it changes. There is no edit mode and no Save button. The season
     picker and *Show signed* are the screen's own: neither is stored, and both
     reset when the screen is left (ADR 0009 §4). *Sign…* on an outstanding
     row of the active season's plan opens the create form's sign entry in a
     dialog (ADR 0023 §6). Esc goes back to that row's Sign…; a save returns
     focus to the row, or to the next outstanding one once it has left the
     list (ADR 0023's amendment to ADR 0006). -->
<script lang="ts">
  import {
    targetDisplay,
    type Priority,
    type TransferPlanSale,
    type TransferPlanTarget,
  } from '@thoross/fm-squad-planner-shared'
  import { POSITION_GROUPS, inPossessionRolesOf } from '@thoross/fm-squad-planner-shared/catalogue'
  import XIcon from '@lucide/svelte/icons/x'
  import { tick } from 'svelte'
  import { resolve } from '$app/paths'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Label } from '@thoross/fm-squad-planner-design-system/ui/label'
  import { Textarea } from '@thoross/fm-squad-planner-design-system/ui/textarea'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import MoneyInput from '#lib/save/MoneyInput.svelte'
  import { roleKey, roleNameOf } from '#lib/depth-chart/operations.ts'
  import CreatePlayerForm from '#lib/players/CreatePlayerForm.svelte'
  import type { PlayerDraft } from '#lib/players/draft.ts'
  import { squadOf, type PlayerWithPositions } from '#lib/players/squad.ts'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import { SeasonPicker } from '#lib/season/season-picker.svelte.ts'
  import type { Edit } from '#lib/save/write-queue.ts'
  import { wageBill } from '#lib/wage-budget/wage-bill.ts'
  import { PERIOD_ABBREVIATIONS } from '#lib/wage-budget/wage-text.ts'
  import {
    PRIORITY_OPTIONS,
    addSale,
    addTarget,
    bandsOf,
    byPriority,
    dayText,
    expectedWageOf,
    planOf,
    removeEntry,
    saleDetail,
    setTargetGroup,
    signedText,
    startPlan,
    summaryText,
    textOrNull,
  } from './plan.ts'
  import { sign, signPrefill } from './sign.ts'

  // Everything below the season is read only while one is shown, so the save,
  // the club and its active season are there.
  const picker = new SeasonPicker()
  const active = $derived(picker.active)
  const season = $derived(picker.season)
  const past = $derived(picker.past)
  const document = $derived(activeSave.current!.document)

  const plan = $derived(season && planOf(document, season.id))

  const squad = $derived(document.players.filter((p) => p.club_id === active!.club_id))
  // Every club's players, as before: a sale outlives its player leaving the club.
  const membersById = $derived(
    new Map(document.clubs.flatMap((c) => squadOf(document, c.id)).map((m) => [m.player.id, m])),
  )

  const sales = $derived(
    byPriority(document.transfer_plan_sales.filter((s) => s.plan_id === plan?.id)),
  )
  const onSellList = $derived(new Set(sales.map((s) => s.player_id)))
  const sellOptions = $derived(
    squad.filter((p) => !onSellList.has(p.id)).map((p) => ({ key: p.id, label: p.name })),
  )

  /** Held by the screen, never stored (ADR 0023 §7). */
  let showSigned = $state(false)
  const targets = $derived(document.transfer_plan_targets.filter((t) => t.plan_id === plan?.id))
  const outstanding = $derived(byPriority(targets.filter((t) => t.signed_at === null)))
  const signed = $derived(byPriority(targets.filter((t) => t.signed_at !== null)))
  /** The buy list's bands: a band per priority, then the signed rows while shown. */
  const targetBands = $derived([
    ...bandsOf(outstanding),
    ...(showSigned && signed.length > 0
      ? [{ key: 'signed', label: 'Signed', entries: signed }]
      : []),
  ])

  /** The active season's bill against its budget; a past season's has no bill (ADR 0021 §3). */
  const budget = $derived.by(() => {
    if (past || season === null || squad.length === 0) {
      return null
    }
    const bill = wageBill(squad, season)
    return bill.headroom === null ? null : { headroom: bill.headroom, period: bill.period }
  })

  const groupOptions = POSITION_GROUPS.map((group) => ({ key: group, label: group }))
  const roleOptions = (group: string) =>
    inPossessionRolesOf(group).map((name) => ({ key: roleKey(group, name), label: name }))

  /**
   * Why a target's last edit was refused, in the package's words, by target:
   * clearing its name or its group would leave it neither (ADR 0023 §3).
   */
  let refused: Record<string, string | undefined> = $state({})

  const edit = (edits: Edit[]) => activeSave.edit(edits)

  /** The last row removed, and its list, until Undo puts it back or another goes. */
  let removed: { list: 'sell' | 'buy'; name: string; restore: Edit } | null = $state.raw(null)

  function remove(
    entity: 'transfer_plan_sale' | 'transfer_plan_target',
    row: TransferPlanSale | TransferPlanTarget,
    name: string,
  ): void {
    const { version, ...kept } = row
    void version
    edit(removeEntry(entity, row.id))
    removed = {
      list: entity === 'transfer_plan_sale' ? 'sell' : 'buy',
      name,
      // A fresh id: the old one went with the delete.
      restore: {
        op: 'create',
        entity,
        row: { ...$state.snapshot(kept), id: crypto.randomUUID() },
      } as Edit,
    }
  }

  function undo(): void {
    const { restore } = removed!
    removed = null
    // Picking the player again since leaves nothing to put back.
    if (
      restore.op === 'create' &&
      restore.entity === 'transfer_plan_sale' &&
      onSellList.has(restore.row.player_id)
    ) {
      return
    }
    edit([restore])
  }

  /** The target the sign dialog is open on (ADR 0023 §6). */
  let signing: TransferPlanTarget | null = $state(null)
  let signDraft: PlayerDraft | null = $state(null)

  const focusById = (id: string) => window.document.getElementById(id)?.focus()

  /** Esc, or the dialog closing: back to the row's Sign…, with nothing saved. */
  async function closeSign(): Promise<void> {
    const target = signing!
    signing = null
    signDraft = null
    await tick()
    focusById(`sign-${target.id}`)
  }

  /**
   * Make the player and mark the target signed. Focus goes back to the row,
   * which is still shown with *Show signed* on; otherwise to the next
   * outstanding row's Sign…, or the blank row when none is left.
   */
  function saveSigning(signed: PlayerWithPositions): EditResult {
    const target = signing!
    const next = outstanding[outstanding.findIndex((t) => t.id === target.id) + 1]
    const result = sign(edit, document, target.id, signed)
    if (result.ok) {
      signing = null
      signDraft = null
      void tick().then(() => {
        if (showSigned) {
          focusById(`target-name-${target.id}`)
        } else if (next === undefined) {
          draftName?.focus()
        } else {
          focusById(`sign-${next.id}`)
        }
      })
    }
    return result
  }

  /**
   * A row moves as soon as its priority changes; focus stays on that row's
   * Priority select (ADR 0023 §5).
   */
  async function setPriority(
    entry: TransferPlanSale | TransferPlanTarget,
    entity: 'transfer_plan_sale' | 'transfer_plan_target',
    priority: Priority,
  ): Promise<void> {
    edit([{ op: 'update', entity, row: { ...entry, priority } } as Edit])
    await tick()
    window.document.getElementById(`priority-${entry.id}`)?.focus()
  }

  function setPlanNotes(notes: string): void {
    edit([{ op: 'update', entity: 'transfer_plan', row: { ...plan!, notes: textOrNull(notes) } }])
  }

  function setSaleNotes(sale: TransferPlanSale, notes: string): void {
    edit([
      { op: 'update', entity: 'transfer_plan_sale', row: { ...sale, notes: textOrNull(notes) } },
    ])
  }

  function updateTarget(target: TransferPlanTarget, fields: Partial<TransferPlanTarget>): void {
    const result = edit([
      { op: 'update', entity: 'transfer_plan_target', row: { ...target, ...fields } },
    ])
    refused[target.id] =
      !result.ok && result.reason === 'invalid' ? result.rejections[0]?.message : undefined
  }

  /** Targets whose Expected wage cell holds text that is not an amount. */
  let wageRefused: Record<string, boolean> = $state({})

  /**
   * A first wage goes in the active season's budget period, else per week
   * (client ADR 0030 §2). An edit keeps the target's own period, the one its
   * cell shows, so a changed figure never changes unit unseen.
   */
  const wagePeriod = $derived(active?.wage_budget_period ?? 'per_week')

  // An editable amount shows its pence, so what is stored is what is seen.
  const AMOUNT = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })

  function setExpectedWage(target: TransferPlanTarget, text: string): void {
    const fields = expectedWageOf(text, target.expected_wage_period ?? wagePeriod)
    wageRefused[target.id] = fields === null
    if (fields !== null) {
      updateTarget(target, fields)
    }
  }

  // The buy table's blank row.
  let draft = $state({
    name: '',
    position_group: null as string | null,
    in_possession_role: null as string | null,
  })
  let draftName: HTMLInputElement | null = $state(null)

  /**
   * Enter in any of the blank row's cells adds the target once it has a name
   * or a group (ADR 0023 §6). An open select's Enter is its own pick: it had
   * not closed yet when the key reached the row.
   */
  async function onDraftKeydown(event: KeyboardEvent): Promise<void> {
    const target = event.target as HTMLElement
    if (event.key !== 'Enter' || target.getAttribute('aria-expanded') === 'true') {
      return
    }
    event.preventDefault()
    const edits = addTarget(plan!.id, draft)
    if (edits === null || !edit(edits).ok) {
      return
    }
    draft = { name: '', position_group: null, in_possession_role: null }
    await tick()
    draftName?.focus()
  }
</script>

{#snippet targetRow(target: TransferPlanTarget)}
  {@const display = targetDisplay(target)}
  <tr
    class={['border-t border-border align-top', target.signed_at !== null && 'bg-muted/60']}
    data-signed={target.signed_at !== null || undefined}
  >
    <td class="py-2 pr-2">
      <!-- A target with no name reads as its position, which its empty
           name cell shows until a name is typed (ADR 0023 §3). -->
      <Input
        id={`target-name-${target.id}`}
        aria-label={`Name for ${display}`}
        placeholder={target.name === null ? display : 'Name'}
        value={target.name ?? ''}
        aria-invalid={refused[target.id] !== undefined || undefined}
        aria-describedby={refused[target.id] ? `refused-${target.id}` : undefined}
        oninput={(event) => updateTarget(target, { name: textOrNull(event.currentTarget.value) })}
        onblur={(event) => {
          if (refused[target.id]) {
            event.currentTarget.value = target.name ?? ''
            refused[target.id] = undefined
          }
        }}
      />
      {#if refused[target.id]}
        <p id={`refused-${target.id}`} class="mt-1 text-xs text-destructive">
          {refused[target.id]}
        </p>
      {/if}
    </td>
    <td class="py-2 pr-2" data-cap="Position group">
      <Select
        id={`group-${target.id}`}
        label={`Position group for ${display}`}
        hideLabel
        options={groupOptions}
        bind:value={
          () => target.position_group, (key) => updateTarget(target, setTargetGroup(target, key))
        }
      />
    </td>
    <td class="py-2 pr-2" data-cap="Role">
      {#if target.position_group === null}
        <span class="block py-1.5 text-muted-foreground">Pick a group first</span>
      {:else}
        {@const group = target.position_group}
        <Select
          id={`role-${target.id}`}
          label={`Role for ${display}`}
          hideLabel
          options={roleOptions(group)}
          bind:value={
            () =>
              target.in_possession_role === null ? null : roleKey(group, target.in_possession_role),
            (key) =>
              updateTarget(target, {
                in_possession_role: key === null ? null : roleNameOf(key),
              })
          }
        />
      {/if}
    </td>
    <td class="py-2 pr-2" data-cap="Priority">
      <Select
        id={`priority-${target.id}`}
        label={`Priority for ${display}`}
        hideLabel
        required
        options={PRIORITY_OPTIONS}
        bind:value={
          () => target.priority,
          (key) => setPriority(target, 'transfer_plan_target', key as Priority)
        }
      />
    </td>
    <td class="py-2 pr-2" data-cap="Expected wage">
      <MoneyInput
        aria-label={`Expected wage for ${display}`}
        inputmode="decimal"
        currency={document.save.display_currency}
        trailing={PERIOD_ABBREVIATIONS[target.expected_wage_period ?? wagePeriod]}
        value={target.expected_wage_amount === null
          ? ''
          : AMOUNT.format(target.expected_wage_amount)}
        aria-invalid={wageRefused[target.id] || undefined}
        aria-describedby={wageRefused[target.id] ? `wage-refused-${target.id}` : undefined}
        onchange={(event) => setExpectedWage(target, event.currentTarget.value)}
      />
      {#if wageRefused[target.id]}
        <p id={`wage-refused-${target.id}`} class="mt-1 text-xs text-destructive">
          Enter the wage as a number, such as 3,500
        </p>
      {/if}
    </td>
    <td class="py-2 pr-2" data-cap="Notes">
      <Input
        aria-label={`Notes for ${display}`}
        value={target.notes ?? ''}
        oninput={(event) => updateTarget(target, { notes: textOrNull(event.currentTarget.value) })}
      />
    </td>
    <td class="flex gap-1 py-2">
      <!-- Only today's squad takes a signing, so a past season's
           plan doesn't offer it. -->
      {#if target.signed_at !== null}
        {@const line = signedText(target, document.players)}
        {#if line.player}
          <!-- The fragment names the player's row; `resolve` takes a path alone. -->
          <!-- eslint-disable svelte/no-navigation-without-resolve -->
          <a
            href={`${resolve('/(app)/squad')}#player-name-${line.player.id}`}
            aria-label={`${line.text}: ${line.player.name}`}
            class="py-1 text-xs whitespace-nowrap underline"
          >
            {line.text}
          </a>
          <!-- eslint-enable svelte/no-navigation-without-resolve -->
        {:else}
          <span class="py-1 text-xs">{line.text}</span>
        {/if}
      {:else if !past}
        <Button
          id={`sign-${target.id}`}
          variant="outline"
          size="sm"
          aria-label={`Sign ${display}`}
          onclick={() => (signing = target)}
        >
          Sign…
        </Button>
      {/if}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${display}`}
        onclick={() => remove('transfer_plan_target', target, display)}
      >
        <XIcon />
      </Button>
    </td>
  </tr>
{/snippet}

{#snippet band(label: string, count: number, columns: number)}
  <tr data-band class="border-t border-border">
    <th scope="colgroup" colspan={columns} class="pt-3 pb-1 text-left text-xs font-semibold">
      {`${label} `}<span class="font-normal text-muted-foreground">{`· ${count}`}</span>
    </th>
  </tr>
{/snippet}

<div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pb-6">
  <div class="grid gap-1">
    <h1 class="font-heading text-xl font-semibold">Transfers</h1>
    {#if season && plan}
      <p class="text-sm text-muted-foreground">
        {summaryText({
          label: season.label,
          toSell: sales.length,
          toSign: outstanding.length,
          signed: signed.length,
          past,
          budget,
          currency: document.save.display_currency,
        })}
      </p>
      <p class="text-sm text-muted-foreground">Every change on this screen saves as you make it.</p>
    {:else if season}
      <p class="text-sm text-muted-foreground">{`Nothing planned for ${season.label} yet.`}</p>
    {/if}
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
    <span>The club has no active season, so there is no transfer plan to show.</span>
    <a href={resolve('/(app)/settings')} class="underline">Set one up in season settings</a>
  </p>
{:else}
  {#if past}
    <div class="mb-6 grid gap-0.5 rounded-lg border border-dashed border-input bg-muted px-3 py-2">
      <p class="text-sm font-medium">{`Viewing ${season.label}, a past season`}</p>
      {#if plan}
        <p class="text-sm text-muted-foreground">
          Its plan stays editable as a record of what was intended. Signing is for the active season
          only.
        </p>
      {/if}
    </div>
  {/if}

  {#if plan === null}
    <section class="grid max-w-xl justify-items-start gap-3 rounded-lg border border-border p-6">
      <h2 class="text-lg font-semibold">{`No transfer plan for ${season.label}`}</h2>
      <p class="text-sm text-muted-foreground">
        A plan holds a sell list of your players and a buy list of targets, each by priority.
        Pressing Sell on the squad screen starts one too.
      </p>
      {#if past}
        <p class="text-sm text-muted-foreground">
          The season is over, but a plan can still be started to record what happened.
        </p>
      {/if}
      <Button onclick={() => edit(startPlan(season.id))}>
        {`Start a plan for ${season.label}`}
      </Button>
    </section>
  {:else}
    <div class="grid gap-8">
      <section aria-labelledby="buy-heading" class="grid gap-2">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-baseline gap-3">
            <h2 id="buy-heading" class="font-heading text-lg font-semibold">Buy</h2>
            <span class="text-sm text-muted-foreground">{`${outstanding.length} to sign`}</span>
          </div>
          <div class="flex items-center gap-2">
            <Checkbox id="show-signed" bind:checked={showSigned} />
            <Label for="show-signed">{`Show signed (${signed.length})`}</Label>
          </div>
        </div>
        <table class="plan buy w-full text-sm" aria-labelledby="buy-heading">
          <thead class="text-left text-muted-foreground">
            <tr>
              <th scope="col" class="py-2 font-medium">Target</th>
              <th scope="col" class="w-44 py-2 font-medium">Position group</th>
              <th scope="col" class="w-52 py-2 font-medium">Role</th>
              <th scope="col" class="w-32 py-2 font-medium">Priority</th>
              <th scope="col" class="w-36 py-2 font-medium">Expected wage</th>
              <th scope="col" class="py-2 font-medium">Notes</th>
              <th scope="col" class="w-28 py-2"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each targetBands as group (group.key)}
              {@render band(group.label, group.entries.length, 7)}
              {#each group.entries as target (target.id)}
                {@render targetRow(target)}
              {/each}
            {:else}
              {#if targets.length > 0}
                <tr class="border-t border-border">
                  <td colspan="7" class="py-3 text-muted-foreground">Every target is signed</td>
                </tr>
              {/if}
            {/each}
            <!-- The blank row: Enter in any of its cells adds the target. -->
            <tr class="border-t border-border align-top" onkeydown={onDraftKeydown}>
              <td class="py-2 pr-2">
                <Input
                  bind:ref={draftName}
                  aria-label="New target name"
                  placeholder="Add a target…"
                  bind:value={draft.name}
                />
              </td>
              <td class="py-2 pr-2" data-cap="Position group">
                <Select
                  id="new-target-group"
                  label="New target position group"
                  hideLabel
                  options={groupOptions}
                  bind:value={
                    () => draft.position_group, (key) => (draft = setTargetGroup(draft, key))
                  }
                />
              </td>
              <td class="py-2 pr-2" data-cap="Role">
                {#if draft.position_group === null}
                  <span class="block py-1.5 text-muted-foreground">Pick a group first</span>
                {:else}
                  {@const group = draft.position_group}
                  <Select
                    id="new-target-role"
                    label="New target role"
                    hideLabel
                    options={roleOptions(group)}
                    bind:value={
                      () =>
                        draft.in_possession_role === null
                          ? null
                          : roleKey(group, draft.in_possession_role),
                      (key) => (draft.in_possession_role = key === null ? null : roleNameOf(key))
                    }
                  />
                {/if}
              </td>
              <td colspan="4" class="py-2 text-xs text-muted-foreground">
                Enter in the name adds it at Medium. A name, a position group, or both.
              </td>
            </tr>
          </tbody>
        </table>
        {#if removed?.list === 'buy'}
          <p role="status" class="flex items-center gap-2 text-sm">
            <span>{`Removed ${removed.name} from the buy list.`}</span>
            <Button variant="link" size="sm" class="px-0" onclick={undo}>Undo</Button>
          </p>
        {/if}
      </section>

      <section aria-labelledby="sell-heading" class="grid gap-2">
        <div class="flex items-baseline gap-3">
          <h2 id="sell-heading" class="font-heading text-lg font-semibold">Sell</h2>
          <span class="text-sm text-muted-foreground">
            {`${sales.length} ${sales.length === 1 ? 'player' : 'players'}`}
          </span>
        </div>
        <table class="plan sell w-full text-sm" aria-labelledby="sell-heading">
          <thead class="text-left text-muted-foreground">
            <tr>
              <th scope="col" class="py-2 font-medium">Player</th>
              <th scope="col" class="w-36 py-2 font-medium">Contract ends</th>
              <th scope="col" class="w-32 py-2 font-medium">Priority</th>
              <th scope="col" class="py-2 font-medium">Notes</th>
              <th scope="col" class="w-10 py-2"><span class="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {#each bandsOf(sales) as group (group.key)}
              {@render band(group.label, group.entries.length, 5)}
              {#each group.entries as sale (sale.id)}
                {@const { player, positions } = membersById.get(sale.player_id)!}
                <tr class="border-t border-border align-top">
                  <th scope="row" class="py-2 pr-4 text-left font-normal">
                    <span class="font-medium">{player.name}</span>
                    <span class="block text-xs text-muted-foreground">
                      {saleDetail(player, positions, document.save.display_currency)}
                    </span>
                  </th>
                  <td class="py-2 pr-2 tabular-nums" data-cap="Contract ends">
                    {player.contract_expiry === null ? 'Not set' : dayText(player.contract_expiry)}
                  </td>
                  <td class="py-2 pr-2" data-cap="Priority">
                    <Select
                      id={`priority-${sale.id}`}
                      label={`Priority for ${player.name}`}
                      hideLabel
                      required
                      options={PRIORITY_OPTIONS}
                      bind:value={
                        () => sale.priority,
                        (key) => setPriority(sale, 'transfer_plan_sale', key as Priority)
                      }
                    />
                  </td>
                  <td class="py-2 pr-2" data-cap="Notes">
                    <Input
                      aria-label={`Notes for ${player.name}`}
                      value={sale.notes ?? ''}
                      oninput={(event) => setSaleNotes(sale, event.currentTarget.value)}
                    />
                  </td>
                  <td class="py-2">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${player.name}`}
                      onclick={() => remove('transfer_plan_sale', sale, player.name)}
                    >
                      <XIcon />
                    </Button>
                  </td>
                </tr>
              {/each}
            {:else}
              <tr class="border-t border-border">
                <td colspan="5" class="py-3 text-muted-foreground">Nobody is on the sell list.</td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if removed?.list === 'sell'}
          <p role="status" class="flex items-center gap-2 text-sm">
            <span>{`Removed ${removed.name} from the sell list.`}</span>
            <Button variant="link" size="sm" class="px-0" onclick={undo}>Undo</Button>
          </p>
        {/if}
        <div class="flex flex-wrap items-end gap-x-4 gap-y-1">
          <div class="w-64">
            <Select
              id="add-sale"
              label="Add a player to sell"
              options={sellOptions}
              bind:value={() => null, (key) => key !== null && edit(addSale(plan.id, key))}
            />
          </div>
          <p class="pb-2 text-xs text-muted-foreground">
            Picking a player adds them at Medium. Sell on the squad screen adds them too.
          </p>
        </div>
      </section>

      <section aria-labelledby="plan-notes-heading" class="grid max-w-2xl gap-2">
        <h2 id="plan-notes-heading" class="font-heading text-lg font-semibold">Plan notes</h2>
        <Textarea
          id="plan-notes"
          aria-labelledby="plan-notes-heading"
          value={plan.notes ?? ''}
          oninput={(event) => setPlanNotes(event.currentTarget.value)}
        />
      </section>
    </div>
  {/if}
{/if}

<Dialog.Root open={signing !== null} onOpenChange={(next) => next || closeSign()}>
  <Dialog.Content
    class="max-h-[90vh] content-start gap-6 overflow-y-auto p-6 sm:max-w-5xl sm:p-8"
    onOpenAutoFocus={(event) => event.preventDefault()}
    onCloseAutoFocus={(event) => event.preventDefault()}
  >
    {#if signing !== null}
      <Dialog.Header>
        <Dialog.Title>{`Sign ${targetDisplay(signing)}`}</Dialog.Title>
      </Dialog.Header>
      {#key signing.id}
        <CreatePlayerForm
          entry="sign"
          prefill={signPrefill(signing, wagePeriod, active!.end_date)}
          clubId={active!.club_id}
          squad={squadOf(document, active!.club_id)}
          currency={document.save.display_currency}
          bind:draft={signDraft}
          onsave={saveSigning}
          onback={closeSign}
        />
      {/key}
    {/if}
  </Dialog.Content>
</Dialog.Root>

<style>
  /* Below 768px each row becomes a card: the header row is kept for screen
     readers, and each control gets its column's caption above it. */
  @media (max-width: 767px) {
    .plan,
    .plan tbody {
      display: block;
    }
    .plan thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .plan tbody tr {
      display: grid;
      grid-template-columns: 1fr auto;
      grid-template-areas: 'name name' 'notes notes' 'prio acts';
      gap: var(--space-2);
      padding-block: var(--space-3);
    }
    .sell tbody tr {
      grid-template-areas: 'name name' 'ends ends' 'notes notes' 'prio acts';
    }
    .buy tbody tr {
      grid-template-areas: 'name name' 'group group' 'role role' 'wage wage' 'notes notes' 'prio acts';
    }
    .sell tbody tr > :nth-child(2) {
      grid-area: ends;
    }
    /* A band row is a heading, not a card. */
    .plan tbody tr[data-band] {
      display: block;
      padding-block: var(--space-2) 0;
    }
    .plan tbody tr > * {
      display: block;
      width: auto;
      padding: 0;
    }
    .plan tbody tr > :empty {
      display: none;
    }
    .plan tbody tr > :nth-child(1) {
      grid-area: name;
    }
    .sell tbody tr > :nth-child(3),
    .buy tbody tr > :nth-child(4) {
      grid-area: prio;
    }
    .buy tbody tr > :nth-child(5) {
      grid-area: wage;
    }
    .sell tbody tr > :nth-child(4),
    .buy tbody tr > :nth-child(6) {
      grid-area: notes;
    }
    .sell tbody tr > :nth-child(5),
    .buy tbody tr > :nth-child(7) {
      grid-area: acts;
      display: flex;
      align-items: end;
      gap: var(--space-1);
    }
    .buy tbody tr > :nth-child(2) {
      grid-area: group;
    }
    .buy tbody tr > :nth-child(3) {
      grid-area: role;
    }
    [data-cap]::before {
      content: attr(data-cap) / '';
      display: block;
      margin-bottom: var(--space-1);
      font-size: var(--text-xs);
      color: var(--text-muted);
    }
  }
</style>
