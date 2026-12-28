<!-- The depth chart (ADR 0029, with ADR 0019 §§6–9 and ADR 0012), top to
     bottom: the title; the formation tabs with the open tab's actions right
     of them (rename, change shape, and in More ▾ move left or right, and
     delete behind a confirm that names who leaves its chart); the pitch
     toolbar; the pitch with the Depth risk card under it, or on the toolbar's
     second tab the squad list; and the selected position's panel (FA 17). The
     toolbar says how much of the formation is covered and switches the cards
     between names, ability and age; an empty squad gets its status line only.
     The formation tabs activate on Enter, Space or a click only, because
     opening one moves `active_formation_id`; the trailing + Add formation…
     opens the grid dialog, and saving appends the new tab, opens it and
     makes it active. A club with no formation gets a bare pitch
     with "Pick a shape" over it: a preset, or *Custom…* for the grid dialog.
     The selected position is the screen's own, and always set: on open and on
     a tab switch it is the first finding's position, otherwise the first in
     `sort_order`; a finding or a card selects another. A mouse, pen or touch
     user can drag a card's player onto another card, which places at #1 (ADR
     0007 §2). One polite live region says what
     each operation did, a drop included. Players carry their registration
     tags, read-only (ADR 0024 §§3–4). -->
<script lang="ts">
  import PlusIcon from '@lucide/svelte/icons/plus'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { tick } from 'svelte'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import * as DropdownMenu from '@thoross/fm-squad-planner-design-system/ui/dropdown-menu'
  import * as Empty from '@thoross/fm-squad-planner-design-system/ui/empty'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Label } from '@thoross/fm-squad-planner-design-system/ui/label'
  import FormationDialog from '#lib/formations/FormationDialog.svelte'
  import { Pitch, type PositionCardShow } from '@thoross/fm-squad-planner-design-system'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Tabs from '@thoross/fm-squad-planner-design-system/ui/tabs'
  import * as ToggleGroup from '@thoross/fm-squad-planner-design-system/ui/toggle-group'
  import { resolve } from '$app/paths'
  import DepthRiskFindings from '#lib/depth-risk/DepthRiskFindings.svelte'
  import { depthRisk, formationSlice, groupByPosition } from '#lib/depth-risk/depth-risk.ts'
  import PickerDialog from '#lib/depth-chart/PickerDialog.svelte'
  import PositionPanel from '#lib/depth-chart/PositionPanel.svelte'
  import PositionPitch from '#lib/depth-chart/PositionPitch.svelte'
  import SquadList from '#lib/depth-chart/SquadList.svelte'
  import { cardId, coveredCount, squadGroupsOf, squadRowId } from '#lib/depth-chart/grid.ts'
  import { pitchSummary } from '#lib/depth-risk/words.ts'
  import AddPlayerDialog from '#lib/players/AddPlayerDialog.svelte'
  import { Drag } from '#lib/depth-chart/drag.svelte.ts'
  import { dropAction, parseDrag, parseDrop } from '#lib/depth-chart/drop.ts'
  import { place, type ChartAction } from '#lib/depth-chart/operations.ts'
  import { slotOf, slotOptions } from '#lib/depth-chart/pickers.ts'
  import { takeGridOnArrival } from '#lib/shell/arrival.ts'
  import {
    addFormation,
    deleteFormation,
    formationsOf,
    positionsOf,
    moveFormation,
    renameFormation,
    switchFormation,
    whoLeavesTheChart,
  } from '#lib/formations/edits.ts'
  import { changeShape, type Pairings } from '#lib/formations/change-shape.ts'
  import { PRESETS } from '#lib/formations/presets.ts'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import type { Edit } from '#lib/save/write-queue.ts'

  // The screen renders only over a ready save, whose active club exists.
  const save = $derived(activeSave.current!.document)
  const club = $derived(activeSave.activeClub!)
  const tabs = $derived(formationsOf(save, club.id))
  const open = $derived(activeSave.activeFormation)

  let creating = $state(takeGridOnArrival())
  let reshaping = $state(false)
  let renaming = $state(false)
  let newName = $state('')
  let deleting = $state(false)
  /** Why the last edit from this screen was not made. */
  let refusal = $state('')
  let cancel: HTMLButtonElement | null = $state(null)

  const why = (result: Exclude<EditResult, { ok: true }>) =>
    result.reason === 'reloading'
      ? 'The save is reloading. Try again in a moment.'
      : result.rejections.map((r) => r.message).join(' ')

  function run(edits: readonly Edit[]): EditResult {
    const result = activeSave.edit(edits)
    refusal = result.ok ? '' : why(result)
    return result
  }

  const create = (name: string, slots: readonly SlotCode[]) =>
    activeSave.edit(addFormation(save, club, name, slots))

  /** Change the open tab's shape, then say who went to Nobody. */
  function reshape(slots: readonly SlotCode[], pairings: Pairings): EditResult {
    const { edits, summary } = changeShape(save, open!.id, slots, pairings)
    const result = run(edits)
    if (result.ok) {
      void announce(summary === '' ? `${open!.name} has its new shape.` : summary)
    }
    return result
  }

  /** + Add formation…'s value: opening it opens the grid dialog, not a tab. */
  const NEW_TAB = 'new-formation'

  function openTab(id: string) {
    if (id === NEW_TAB) {
      creating = true
    } else {
      // bits-ui only reports a change, never the open tab picked again.
      run(switchFormation(club, id))
    }
  }

  function startRename() {
    newName = open!.name
    renaming = true
  }

  function rename(event: SubmitEvent) {
    event.preventDefault()
    if (newName.trim() !== '' && run(renameFormation(open!, newName)).ok) {
      renaming = false
    }
  }

  function remove() {
    if (run(deleteFormation(save, open!.id)).ok) {
      deleting = false
    }
  }

  // Read only under an open tab.
  const positions = $derived(positionsOf(save, open!.id))
  /** The open tab's findings (ADR 0012 §8), not only the active formation's. */
  const emptySquad = $derived(!save.players.some((p) => p.club_id === club.id))
  /** The Empty card's Add player is open: the card holds it, so it stays past the first player. */
  let addingFirst = $state(false)
  // An empty squad's every position is "nobody assigned": that's a new save, not
  // eleven problems, so its pitch shows no findings.
  const findings = $derived(emptySquad ? [] : depthRisk(formationSlice(save, open!.id)))
  const findingsAt = $derived(groupByPosition(findings))
  const summary = $derived(
    pitchSummary(open!.name, positions.length, coveredCount(save, open!.id), findings),
  )
  const unplaced = $derived(squadGroupsOf(save, open!.id).unassigned.length)

  /** The pitch toolbar's tab, and what the cards show (FA 17). */
  let view: 'pitch' | 'squad' = $state('pitch')
  let show: PositionCardShow = $state('ability')

  /** The position picked on this tab, kept on the screen only (ADR 0029 §2). */
  let picked: { formationId: string; positionId: string } | null = $state(null)
  const selected = $derived.by(() => {
    if (picked?.formationId === open!.id && positions.some((p) => p.id === picked!.positionId)) {
      return picked.positionId
    }
    // Every formation has eleven positions (ADR 0019), so there is a first.
    return findings[0]?.formation_position_id ?? positions[0].id
  })
  // Pin the opening choice, so a finding resolved in the panel doesn't move it.
  $effect(() => {
    if (open !== null && picked?.positionId !== selected) {
      picked = { formationId: open.id, positionId: selected }
    }
  })
  const selectedPosition = $derived(positions.find((p) => p.id === selected))

  /** The pitch's roving card and the squad list's roving row. */
  let cursor: string | null = $state(null)
  let squadCurrent: string | null = $state(null)
  /** What the one live region last said. */
  let announcement = $state('')

  /** A finding selects its position, and focus moves to its card (ADR 0029 §2). */
  async function selectFromFinding(positionId: string) {
    picked = { formationId: open!.id, positionId }
    cursor = positionId
    await tick()
    const card = document.getElementById(cardId(positionId))!
    card.focus()
    card.scrollIntoView({ block: 'center' })
  }

  let picker: { readonly playerId: string } | null = $state(null)
  let picking = $state(false)

  /** Say it, even when it is what was said last. */
  async function announce(text: string) {
    announcement = ''
    await tick()
    announcement = text
  }

  /** One chart operation: one edit, then its sentence. */
  function act({ edits, announcement: text }: ChartAction): EditResult {
    const result = edits.length === 0 ? ({ ok: true } as const) : run(edits)
    if (result.ok) {
      void announce(text)
    }
    return result
  }

  const openPlayer = (playerId: string) => {
    picker = { playerId }
    picking = true
  }

  /** *Place <name> at…*'s words and options, from the squad list (ADR 0007 §1). */
  const pickerView = $derived.by(() => {
    if (picker === null || open === null) {
      return null
    }
    const { playerId } = picker
    const name = save.players.find((p) => p.id === playerId)!.name
    return {
      title: `Place ${name} at…`,
      label: 'Slot',
      options: slotOptions(save, open.id, playerId),
      returnFocus: squadRowId(playerId),
      onpick: (key: string) => {
        const { positionId, rank } = slotOf(key)
        act(place(save, open.id, positionId, playerId, rank))
      },
    }
  })

  /** What a drop would do, from the keys the drag read off the chart. */
  function dropOf(source: string, target: string | null) {
    const from = parseDrag(source)!
    const to = target === null ? null : parseDrop(target)
    return { from, action: to === null ? null : dropAction(save, open!.id, from, to) }
  }

  /** The drag: its label says, in the announcement's words, what the drop would do. */
  const drag = new Drag({
    describe: (source, target) => {
      const { from, action } = dropOf(source, target)
      return action?.announcement ?? save.players.find((p) => p.id === from.playerId)!.name
    },
    ondrop: async (source, target) => {
      const from = parseDrag(source)!
      const to = parseDrop(target)!
      if (!act(dropAction(save, open!.id, from, to)).ok) {
        return
      }
      // A card dropped on a card follows its player there.
      cursor = to.positionId
      await tick()
      document.getElementById(cardId(to.positionId))!.focus()
    },
  })

  /** What the delete confirm says happens to the chart's players. */
  const leaving = $derived(open === null ? '' : whoLeavesTheChart(save, open.id))
</script>

<svelte:head>
  <title>Depth chart · FM Squad Planner</title>
</svelte:head>

<h1 class="text-xl font-semibold">Depth chart</h1>

{#if refusal}
  <p class="text-sm text-destructive" role="alert">{refusal}</p>
{/if}

{#snippet pitchAndRisk()}
  <!-- Depth risk sits under the pitch, as in Figma (FA 19). Below 640px four
       cards don't fit side by side, so the pitch scrolls. -->
  <div
    class="overflow-x-auto"
    {@attach (node) => {
      node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2
    }}
  >
    <div class="min-w-[600px] sm:min-w-0">
      <PositionPitch
        {save}
        formationId={open!.id}
        findings={findingsAt}
        {selected}
        {show}
        bind:cursor
        registration={activeSave.registration}
        onselect={(positionId) => (picked = { formationId: open!.id, positionId })}
      />
    </div>
  </div>
  <DepthRiskFindings
    {save}
    {findings}
    positions={positions.length}
    {emptySquad}
    onselect={selectFromFinding}
  />
{/snippet}

{#if tabs.length === 0}
  <!-- A bare pitch, the presets over it (ADR 0019 §6). -->
  <div class="relative">
    <Pitch aria-hidden="true" class="min-h-[34rem]" />
    <div class="absolute inset-0 grid place-items-center p-4">
      <Empty.Root class="max-w-xl rounded-xl border bg-background shadow-(--shadow-raised)">
        <Empty.Header>
          <Empty.Title>Pick a shape</Empty.Title>
          <Empty.Description>
            {`${club.name} has no formation yet. Start from a preset, or pick eleven positions yourself.`}
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <div role="group" aria-label="Presets" class="flex flex-wrap justify-center gap-1.5">
            {#each PRESETS as preset (preset.name)}
              <Button
                variant="outline"
                size="sm"
                onclick={() => run(addFormation(save, club, preset.name, preset.slots))}
              >
                {preset.name}
              </Button>
            {/each}
            <Button size="sm" onclick={() => (creating = true)}>Custom…</Button>
          </div>
        </Empty.Content>
      </Empty.Root>
    </div>
  </div>
{:else}
  <Tabs.Root bind:value={() => open?.id ?? '', openTab} activationMode="manual">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Tabs.List aria-label="Formations">
        {#each tabs as formation (formation.id)}
          <Tabs.Trigger value={formation.id} id={`formation-tab-${formation.id}`}>
            {formation.name}
          </Tabs.Trigger>
        {/each}
        <Tabs.Trigger value={NEW_TAB}>
          <PlusIcon aria-hidden="true" />
          Add formation…
        </Tabs.Trigger>
      </Tabs.List>
      {#if open}
        <div class="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onclick={startRename}>Rename…</Button>
          <Button variant="secondary" size="sm" onclick={() => (reshaping = true)}>
            Change shape…
          </Button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button variant="outline" size="sm" {...props}>
                  More <span aria-hidden="true">▾</span>
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item
                disabled={tabs[0].id === open.id}
                onSelect={() => run(moveFormation(save, open.id, -1))}
              >
                Move left
              </DropdownMenu.Item>
              <DropdownMenu.Item
                disabled={tabs.at(-1)!.id === open.id}
                onSelect={() => run(moveFormation(save, open.id, 1))}
              >
                Move right
              </DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.Item
                variant="destructive"
                onSelect={() => ((refusal = ''), (deleting = true))}
              >
                Delete…
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </div>
      {/if}
    </div>
    {#if open}
      <Tabs.Content value={open.id} class="grid gap-4">
        <div class="grid content-start gap-4" {@attach drag.attach}>
          {#if emptySquad || addingFirst}
            <!-- An empty squad has nobody to count or list: the status line only. -->
            <p class="text-sm text-muted-foreground">{summary}</p>
            {@render pitchAndRisk()}
            <Card.Root>
              <Card.Content>
                <Empty.Root>
                  <Empty.Header>
                    <Empty.Title>The squad is empty</Empty.Title>
                    <Empty.Description>
                      Import your squad from FM, or add players one at a time.
                    </Empty.Description>
                  </Empty.Header>
                  <Empty.Content class="flex-row justify-center gap-2">
                    <Button size="sm" href={resolve('/(app)/import')}>Import players…</Button>
                    <AddPlayerDialog bind:open={addingFirst} clubId={club.id} variant="outline" />
                  </Empty.Content>
                </Empty.Root>
              </Card.Content>
            </Card.Root>
          {:else}
            <Tabs.Root bind:value={view} class="gap-4">
              <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Tabs.List aria-label="Pitch or squad">
                  <Tabs.Trigger value="pitch">Pitch</Tabs.Trigger>
                  <Tabs.Trigger value="squad">{`Not in this formation · ${unplaced}`}</Tabs.Trigger>
                </Tabs.List>
                <p class="ml-auto text-sm text-muted-foreground">{summary}</p>
                {#if view === 'pitch'}
                  <ToggleGroup.Root
                    type="single"
                    variant="outline"
                    aria-label="Show on the cards"
                    bind:value={
                      () => show,
                      // A single toggle group unpresses on a second click: keep one pressed.
                      (value) => {
                        if (value) {
                          show = value
                        }
                      }
                    }
                  >
                    <ToggleGroup.Item value="names">Names</ToggleGroup.Item>
                    <ToggleGroup.Item value="ability">Ability</ToggleGroup.Item>
                    <ToggleGroup.Item value="age">Age</ToggleGroup.Item>
                  </ToggleGroup.Root>
                {/if}
              </div>
              <Tabs.Content value="pitch" class="grid content-start gap-4">
                {@render pitchAndRisk()}
              </Tabs.Content>
              <Tabs.Content value="squad">
                <SquadList
                  {save}
                  formationId={open.id}
                  bind:current={squadCurrent}
                  registration={activeSave.registration}
                  onopen={openPlayer}
                />
              </Tabs.Content>
            </Tabs.Root>
          {/if}
        </div>
        <PositionPanel
          {save}
          formationId={open.id}
          position={selectedPosition!}
          findings={findingsAt.get(selected) ?? []}
          registration={activeSave.registration}
          {act}
          run={(edits) => run(edits)}
        />
      </Tabs.Content>
    {:else}
      <p class="pt-2 text-sm text-muted-foreground">Pick a tab to make it the active formation.</p>
    {/if}
  </Tabs.Root>
{/if}

<p class="sr-only" role="status" aria-live="polite" data-testid="announcer">{announcement}</p>

{#if drag.label !== null}
  <!-- The drop is announced, so the label is only for the eye. -->
  <div
    aria-hidden="true"
    data-testid="drag-label"
    class="border-border-strong pointer-events-none fixed z-50 max-w-xs rounded-md border bg-(--raised) px-2 py-1 text-sm shadow-md"
    style:left={`${drag.x + 12}px`}
    style:top={`${drag.y + 12}px`}
  >
    {drag.label}
  </div>
{/if}

{#if pickerView}
  <PickerDialog
    bind:open={picking}
    title={pickerView.title}
    label={pickerView.label}
    options={pickerView.options}
    onpick={pickerView.onpick}
    returnFocus={pickerView.returnFocus}
  />
{/if}

<FormationDialog bind:open={creating} onsave={create} />

{#if open}
  <FormationDialog bind:open={reshaping} change={{ save, formationId: open.id, apply: reshape }} />
{/if}

<Dialog.Root bind:open={renaming}>
  <Dialog.Content class="sm:max-w-sm">
    <Dialog.Header>
      <Dialog.Title>Rename formation</Dialog.Title>
    </Dialog.Header>
    <form onsubmit={rename} novalidate class="grid gap-4">
      <div class="grid gap-1.5">
        <Label for="rename-formation">Name</Label>
        <Input id="rename-formation" autocomplete="off" bind:value={newName} />
      </div>
      <Dialog.Footer>
        <Button type="submit" disabled={newName.trim() === ''}>Rename</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={deleting}>
  <!-- Opens on Cancel, so a stray Enter keeps the formation. -->
  <AlertDialog.Content
    onOpenAutoFocus={(event) => {
      event.preventDefault()
      cancel?.focus()
    }}
  >
    <AlertDialog.Header>
      <AlertDialog.Title>{`Delete ${open?.name}?`}</AlertDialog.Title>
      <AlertDialog.Description>{`${leaving} This can’t be undone.`}</AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel bind:ref={cancel}>Cancel</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={remove}>
        Delete formation
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
