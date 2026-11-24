<!-- The depth chart (ADR 0019 §§6–9). The active club's formations are tabs in
     tab order, and the selected tab is the active formation: switching tab
     moves `active_formation_id`. "+" at the end opens the grid dialog, and
     saving appends the new tab, opens it and makes it active. The open tab can
     be renamed, moved left or right, and deleted behind a confirm that names
     who leaves its chart, and its shape changed in the grid dialog, players on
     removed positions carried to added ones (ADR 0019 §8). A club with no formation is asked to pick a shape:
     a preset, or *Custom…* for the grid dialog. The open tab's panel holds
     the depth chart (ADR 0007): the grid and the squad list, the two Tab stops
     a keyboard user fills it from, the picker either one opens, the roles and
     depth of the position under the cursor, its depth-risk findings (ADR 0012
     §8) and the field view. A mouse, pen
     or touch user can drag players between slots and from the squad list
     instead (ADR 0007 §2), to the same operations. One polite live region
     says what each operation did, a drop included. Players carry their
     registration tags in both, read-only (ADR 0024 §§3–4). -->
<script lang="ts">
  import PlusIcon from '@lucide/svelte/icons/plus'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { tick } from 'svelte'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import * as Empty from '@thoross/fm-squad-planner-design-system/ui/empty'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Label } from '@thoross/fm-squad-planner-design-system/ui/label'
  import FormationDialog from '#lib/formations/FormationDialog.svelte'
  import DepthChart from '#lib/depth-chart/DepthChart.svelte'
  import DepthRiskFindings from '#lib/depth-risk/DepthRiskFindings.svelte'
  import FormationField from '#lib/depth-chart/FormationField.svelte'
  import PickerDialog from '#lib/depth-chart/PickerDialog.svelte'
  import PositionSettings from '#lib/depth-chart/PositionSettings.svelte'
  import SquadList from '#lib/depth-chart/SquadList.svelte'
  import { cellId, squadRowId, type Cursor } from '#lib/depth-chart/grid.ts'
  import { Drag } from '#lib/depth-chart/drag.svelte.ts'
  import { dropAction, parseDrag, parseDrop } from '#lib/depth-chart/drop.ts'
  import {
    changeDepth,
    place,
    takeOutOfSlot,
    reorder,
    setRole,
    type ChartAction,
  } from '#lib/depth-chart/operations.ts'
  import { playerOptions, slotOf, slotOptions } from '#lib/depth-chart/pickers.ts'
  import type { PlayerWithPositions } from '#lib/players/squad.ts'
  import { applyEdits } from '#lib/save/write-queue.ts'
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

  async function select(id: string) {
    if (id !== open?.id) {
      run(switchFormation(club, id))
    }
    await tick()
    document.getElementById(`formation-tab-${id}`)?.focus()
  }

  function onkeydown(event: KeyboardEvent) {
    const at = tabs.findIndex((f) => f.id === open?.id)
    const to = {
      ArrowLeft: Math.max(at - 1, 0),
      ArrowRight: Math.min(at + 1, tabs.length - 1),
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (to === undefined) {
      return
    }
    event.preventDefault()
    void select(tabs[to].id)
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

  /** The chart's roving cell and the squad list's roving row. */
  let cursor: Cursor = $state({ row: 0, col: 0 })
  let squadCurrent: string | null = $state(null)
  /** What the one live region last said. */
  let announcement = $state('')

  type Picker =
    | { readonly kind: 'slot'; readonly positionId: string; readonly rank: number }
    | { readonly kind: 'player'; readonly playerId: string }
  let picker: Picker | null = $state(null)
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

  const openSlot = (positionId: string, rank: number) => {
    picker = { kind: 'slot', positionId, rank }
    picking = true
  }

  const openPlayer = (playerId: string) => {
    picker = { kind: 'player', playerId }
    picking = true
  }

  /** The picker's words and options, from whichever side opened it. */
  const pickerView = $derived.by(() => {
    if (picker === null || open === null) {
      return null
    }
    if (picker.kind === 'slot') {
      const { positionId, rank } = picker
      const code = positionsOf(save, open.id).find((p) => p.id === positionId)!.slot_code
      return {
        title: `Who plays ${code} #${rank}?`,
        label: 'Player',
        options: playerOptions(save, open.id, positionId),
        returnFocus: cellId(positionId, rank),
        onpick: (playerId: string) => act(place(save, open.id, positionId, playerId, rank)),
        create: {
          slotCode: code,
          clubId: club.id,
          onsave: ({ player, positions }: PlayerWithPositions) => {
            const created: Edit = { op: 'create', entity: 'player', row: player, positions }
            // The save is reactive state, which only a snapshot can be copied from.
            const withPlayer = applyEdits($state.snapshot(save), [created])
            const placed = place(withPlayer, open.id, positionId, player.id, rank)
            return act({ ...placed, edits: [created, ...placed.edits] })
          },
        },
      }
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
      create: undefined,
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
      const action = dropAction(save, open!.id, from, to)
      if (action === null || !act(action).ok) {
        return
      }
      // Focus ends where the keyboard leaves it. A slot dropped on a slot
      // follows its player, as Alt+arrows do. A squad row keeps focus, as its
      // picker returns it there, and a slot taken out keeps it, as Delete does.
      // The row moves group when its player is first placed, so it is focused again.
      if (from.kind === 'player') {
        await tick()
        document.getElementById(squadRowId(from.playerId))!.focus()
      } else if (to.kind === 'slot') {
        await tick()
        const landed = save.depth_slots.find(
          (s) => s.formation_position_id === to.positionId && s.player_id === from.playerId,
        )!
        document.getElementById(cellId(to.positionId, landed.rank))!.focus()
      }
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

{#if tabs.length === 0}
  <Empty.Root class="border border-dashed">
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
{:else}
  <div class="flex flex-wrap items-end gap-1 border-b border-border">
    <div
      role="tablist"
      aria-label="Formations"
      class="flex flex-wrap gap-1"
      tabindex="-1"
      {onkeydown}
    >
      {#each tabs as formation (formation.id)}
        {@const selected = formation.id === open?.id}
        <button
          type="button"
          role="tab"
          id={`formation-tab-${formation.id}`}
          aria-selected={selected}
          aria-controls={selected ? 'formation-panel' : undefined}
          tabindex={selected || (open === null && formation === tabs[0]) ? 0 : -1}
          class="-mb-px cursor-pointer rounded-t-md border border-transparent px-3 py-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground aria-selected:border-border aria-selected:border-b-(--bg) aria-selected:bg-(--bg) aria-selected:text-foreground"
          onclick={() => select(formation.id)}
        >
          {formation.name}
        </button>
      {/each}
    </div>
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="New formation"
      onclick={() => (creating = true)}
    >
      <PlusIcon />
    </Button>
  </div>

  {#if open}
    {@const positions = positionsOf(save, open.id)}
    {@const focused = positions[Math.min(cursor.row, positions.length - 1)]}
    <div
      id="formation-panel"
      role="tabpanel"
      aria-labelledby={`formation-tab-${open.id}`}
      class="grid gap-3 pt-2"
    >
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onclick={startRename}>Rename…</Button>
        <Button variant="outline" size="sm" onclick={() => (reshaping = true)}>Change shape…</Button
        >
        <Button
          variant="outline"
          size="sm"
          disabled={tabs[0].id === open.id}
          onclick={() => run(moveFormation(save, open.id, -1))}>Move left</Button
        >
        <Button
          variant="outline"
          size="sm"
          disabled={tabs.at(-1)!.id === open.id}
          onclick={() => run(moveFormation(save, open.id, 1))}>Move right</Button
        >
        <Button variant="destructive" size="sm" onclick={() => ((refusal = ''), (deleting = true))}>
          Delete…
        </Button>
      </div>
      <div class="grid gap-4 lg:grid-cols-[auto_minmax(14rem,18rem)]" {@attach drag.attach}>
        <div class="grid content-start gap-3">
          <DepthChart
            {save}
            formationId={open.id}
            bind:cursor
            registration={activeSave.registration}
            onopen={openSlot}
            onreorder={(positionId, playerId, by) =>
              act(reorder(save, open.id, positionId, playerId, by))}
            onremove={(positionId, playerId) =>
              act(takeOutOfSlot(save, open.id, positionId, playerId))}
          />
          <!-- The roles and depth of the position under the chart's cursor. -->
          <PositionSettings
            position={focused}
            onrole={(kind, key) => run(setRole(save, focused.id, kind, key))}
            ondepth={(depth) => act(changeDepth(save, open.id, focused.id, depth))}
          />
        </div>
        <div class="grid content-start gap-3">
          <SquadList
            {save}
            formationId={open.id}
            bind:current={squadCurrent}
            registration={activeSave.registration}
            onopen={openPlayer}
          />
          <FormationField {save} formationId={open.id} />
          <!-- The open tab's findings, not only the active formation's (ADR 0012 §8). -->
          <DepthRiskFindings {save} formationId={open.id} />
        </div>
      </div>
    </div>
  {:else}
    <p class="pt-2 text-sm text-muted-foreground">Pick a tab to make it the active formation.</p>
  {/if}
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
    create={pickerView.create}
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
      <AlertDialog.Action variant="destructive" onclick={remove}
        >Delete formation</AlertDialog.Action
      >
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
