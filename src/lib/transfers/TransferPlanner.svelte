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
  import {
    POSITION_GROUPS,
    inPossessionRolesOf,
    positionGroupOf,
  } from '@thoross/fm-squad-planner-shared/catalogue'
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
  import { roleKey, roleNameOf } from '#lib/depth-chart/operations.ts'
  import CreatePlayerForm from '#lib/players/CreatePlayerForm.svelte'
  import type { PlayerDraft } from '#lib/players/draft.ts'
  import type { PlayerWithPositions } from '#lib/players/squad.ts'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import type { Edit } from '#lib/save/write-queue.ts'
  import { wageText } from '#lib/wage-budget/wage-text.ts'
  import {
    PRIORITY_OPTIONS,
    addSale,
    addTarget,
    byPriority,
    planOf,
    removeEntry,
    setTargetGroup,
    signedText,
    startPlan,
    textOrNull,
  } from './plan.ts'
  import { sign, signPrefill } from './sign.ts'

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

  const plan = $derived(season && planOf(document, season.id))

  const squad = $derived(document.players.filter((p) => p.club_id === active!.club_id))
  const players = $derived(new Map(document.players.map((p) => [p.id, p])))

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
  const shownTargets = $derived(showSigned ? [...outstanding, ...signed] : outstanding)

  const groupOptions = POSITION_GROUPS.map((group) => ({ key: group, label: group }))
  const roleOptions = (group: string) =>
    inPossessionRolesOf(group).map((name) => ({ key: roleKey(group, name), label: name }))

  /**
   * Why a target's last edit was refused, in the package's words, by target:
   * clearing its name or its group would leave it neither (ADR 0023 §3).
   */
  let refused: Record<string, string | undefined> = $state({})

  const edit = (edits: Edit[]) => activeSave.edit(edits)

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

  /** A player's position groups, in the order of their positions. */
  function groupsOf(playerId: string): string {
    const slots = document.player_positions
      .filter((row) => row.player_id === playerId)
      .map((row) => row.slot_code)
    return [...new Set(slots.map((slot) => positionGroupOf(slot)).filter(Boolean))].join(', ')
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

{#if season === null}
  <p class="text-muted-foreground">
    <span>The club has no active season, so there is no transfer plan to show.</span>
    <a href={resolve('/(app)/settings')} class="underline">Set one up in season settings</a>
  </p>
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

  {#if plan === null}
    <section class="grid max-w-xl justify-items-start gap-3 rounded-lg border border-dashed p-6">
      <h2 class="text-lg font-semibold">{`No transfer plan for ${season.label}`}</h2>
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
      <div class="grid max-w-2xl gap-2">
        <Label for="plan-notes">Plan notes</Label>
        <Textarea
          id="plan-notes"
          value={plan.notes ?? ''}
          oninput={(event) => setPlanNotes(event.currentTarget.value)}
        />
      </div>

      <section aria-labelledby="sell-heading" class="grid gap-2">
        <h2 id="sell-heading" class="text-lg font-semibold">Sell</h2>
        <table class="w-full text-sm" aria-labelledby="sell-heading">
          <thead class="text-left text-muted-foreground">
            <tr>
              <th scope="col" class="py-2 font-medium">Player</th>
              <th scope="col" class="w-32 py-2 font-medium">Priority</th>
              <th scope="col" class="py-2 font-medium">Notes</th>
              <th scope="col" class="w-10 py-2"><span class="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {#each sales as sale (sale.id)}
              {@const player = players.get(sale.player_id)!}
              <tr class="border-t border-border align-top">
                <th scope="row" class="py-2 pr-4 text-left font-normal">
                  <span class="font-medium">{player.name}</span>
                  <span class="block text-xs text-muted-foreground">
                    {[
                      groupsOf(player.id),
                      `${player.age}`,
                      player.wage_amount !== null && player.wage_period !== null
                        ? wageText(player.wage_amount, player.wage_period)
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </th>
                <td class="py-2 pr-2">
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
                <td class="py-2 pr-2">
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
                    onclick={() => edit(removeEntry('transfer_plan_sale', sale.id))}
                  >
                    <XIcon />
                  </Button>
                </td>
              </tr>
            {:else}
              <tr class="border-t border-border">
                <td colspan="4" class="py-3 text-muted-foreground">Nobody on the sell list</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <div class="w-64">
          <Select
            id="add-sale"
            label="Add a player to sell"
            options={sellOptions}
            bind:value={() => null, (key) => key !== null && edit(addSale(plan.id, key))}
          />
        </div>
      </section>

      <section aria-labelledby="buy-heading" class="grid gap-2">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <h2 id="buy-heading" class="text-lg font-semibold">Buy</h2>
          <div class="flex items-center gap-2">
            <Checkbox id="show-signed" bind:checked={showSigned} />
            <Label for="show-signed">{`Show signed (${signed.length})`}</Label>
          </div>
        </div>
        <table class="w-full text-sm" aria-labelledby="buy-heading">
          <thead class="text-left text-muted-foreground">
            <tr>
              <th scope="col" class="py-2 font-medium">Target</th>
              <th scope="col" class="w-44 py-2 font-medium">Position group</th>
              <th scope="col" class="w-52 py-2 font-medium">Role</th>
              <th scope="col" class="w-32 py-2 font-medium">Priority</th>
              <th scope="col" class="py-2 font-medium">Notes</th>
              <th scope="col" class="w-28 py-2"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each shownTargets as target (target.id)}
              {@const display = targetDisplay(target)}
              <tr
                class={[
                  'border-t border-border align-top',
                  target.signed_at !== null && 'bg-muted/60',
                ]}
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
                    oninput={(event) =>
                      updateTarget(target, { name: textOrNull(event.currentTarget.value) })}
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
                  {#if target.signed_at !== null}
                    {@const line = signedText(target, document.players)}
                    <p class="mt-1 text-xs">
                      {`${line.text}`}
                      {#if line.player}
                        <!-- The fragment names the player's row; `resolve` takes a path alone. -->
                        <!-- eslint-disable svelte/no-navigation-without-resolve -->
                        <a
                          href={`${resolve('/(app)/squad')}#player-name-${line.player.id}`}
                          class="underline">{line.player.name}</a
                        >
                        <!-- eslint-enable svelte/no-navigation-without-resolve -->
                      {/if}
                    </p>
                  {/if}
                </td>
                <td class="py-2 pr-2">
                  <Select
                    id={`group-${target.id}`}
                    label={`Position group for ${display}`}
                    hideLabel
                    options={groupOptions}
                    bind:value={
                      () => target.position_group,
                      (key) => updateTarget(target, setTargetGroup(target, key))
                    }
                  />
                </td>
                <td class="py-2 pr-2">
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
                          target.in_possession_role === null
                            ? null
                            : roleKey(group, target.in_possession_role),
                        (key) =>
                          updateTarget(target, {
                            in_possession_role: key === null ? null : roleNameOf(key),
                          })
                      }
                    />
                  {/if}
                </td>
                <td class="py-2 pr-2">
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
                <td class="py-2 pr-2">
                  <Input
                    aria-label={`Notes for ${display}`}
                    value={target.notes ?? ''}
                    oninput={(event) =>
                      updateTarget(target, { notes: textOrNull(event.currentTarget.value) })}
                  />
                </td>
                <td class="flex gap-1 py-2">
                  <!-- Only today's squad takes a signing, so a past season's
                       plan doesn't offer it. -->
                  {#if !past && target.signed_at === null}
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
                    onclick={() => edit(removeEntry('transfer_plan_target', target.id))}
                  >
                    <XIcon />
                  </Button>
                </td>
              </tr>
            {:else}
              {#if targets.length > 0}
                <tr class="border-t border-border">
                  <td colspan="6" class="py-3 text-muted-foreground">Every target is signed</td>
                </tr>
              {/if}
            {/each}
            <!-- The blank row: Enter in any of its cells adds the target. -->
            <tr class="border-2 border-dashed border-border align-top" onkeydown={onDraftKeydown}>
              <td class="py-2 pr-2">
                <Input
                  bind:ref={draftName}
                  aria-label="New target name"
                  placeholder="Add a target…"
                  bind:value={draft.name}
                />
              </td>
              <td class="py-2 pr-2">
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
              <td class="py-2 pr-2">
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
              <td colspan="3"></td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  {/if}
{/if}

<Dialog.Root open={signing !== null} onOpenChange={(next) => next || closeSign()}>
  <Dialog.Content
    class="max-h-[90vh] content-start gap-6 overflow-y-auto p-6 sm:max-w-2xl sm:p-8"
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
          prefill={signPrefill(signing)}
          clubId={active!.club_id}
          bind:draft={signDraft}
          onsave={saveSigning}
          onback={closeSign}
        />
      {/key}
    {/if}
  </Dialog.Content>
</Dialog.Root>
