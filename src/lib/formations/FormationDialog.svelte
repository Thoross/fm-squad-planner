<!-- The grid dialog (ADR 0019 §§4, 7): the presets above the pitch grid, where
     picking one fills the grid; the Name field, which follows the grid until
     the user types in it; the "n of 11" count; and Save, refused until the set is eleven with one GK. Saving hands
     the name and set to `onsave`, which makes the edit; the dialog closes when
     it is made. Clearing Name (or leaving only spaces) returns it to
     following the grid: the field stays empty with the grid's name as its
     placeholder, that name is the one saved, and the next change to the grid
     fills the field again.

     Given `change`, it is Change shape (§8) instead: pre-filled with that
     formation's eleven, with no Name, because the name is left alone. If any
     removed code has players, Save leads to a Move players step, pre-filled
     with the suggested pairings, and its summary says who goes to Nobody.
     `change.apply` then gets the pairings. -->
<script lang="ts">
  import { FORMATION_SIZE, type SaveBundle } from '@thoross/fm-squad-planner-shared'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { tick, untrack } from 'svelte'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Label } from '@thoross/fm-squad-planner-design-system/ui/label'
  import { PositionsGrid } from '@thoross/fm-squad-planner-design-system'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'
  import {
    displacedBy,
    nobodySummary,
    shapeChange,
    shapeChangeProblem,
    slotsOf,
    suggestPairings,
    type Pairings,
  } from './change-shape.ts'
  import MovePlayers from './MovePlayers.svelte'
  import { PRESETS } from './presets.ts'
  import { formationName, presetMatching, shapeProblem } from './shape.ts'

  let {
    open = $bindable(false),
    change = null,
    onsave,
  }: {
    open?: boolean
    /**
     * The formation whose shape this changes, and what makes the change for
     * the new set and its pairings; `null` for a new formation.
     */
    change?: {
      readonly save: SaveBundle
      readonly formationId: string
      readonly apply: (slots: SlotCode[], pairings: Pairings) => EditResult
    } | null
    /** Make the new formation for this name and set. */
    onsave?: (name: string, slots: SlotCode[]) => EditResult
  } = $props()

  let slots: SlotCode[] = $state([])
  /** Change shape's two steps: the grid, then Move players. */
  let step = $state<'shape' | 'move'>('shape')
  /** Each displaced code's pick in the Move players step: an added code, or `null` for Nobody. */
  let moves: Record<string, SlotCode | null> = $state({})
  /** The codes the new shape adds, which the Move players step offers. */
  let added: SlotCode[] = $state([])
  /** Whether this opening has been filled with the formation's eleven. */
  let seeded = false

  $effect.pre(() => {
    if (open && !seeded) {
      seeded = true
      untrack(() => {
        if (change !== null) {
          slots = slotsOf(change.save, change.formationId)
        }
      })
    }
  })

  const displaced = $derived(
    change === null ? [] : displacedBy(change.save, change.formationId, slots),
  )
  const pairings: Pairings = $derived(
    new Map(Object.entries(moves) as [SlotCode, SlotCode | null][]),
  )
  /** What is in Name since the user typed in it; `null` while the field shows the grid's name. */
  let typed = $state<string | null>(null)
  let refusal = $state('')

  const gridName = $derived(formationName(slots))
  /** An empty or blank Name follows the grid. */
  const following = $derived(typed === null || typed.trim() === '')
  const name = $derived(following ? gridName : typed!)
  const problem = $derived(
    change === null
      ? shapeProblem(slots)
      : shapeChangeProblem(slotsOf(change.save, change.formationId), slots),
  )
  const matching = $derived(presetMatching(slots))

  /** A new set from a preset or the grid, which a following Name shows. */
  function reshape(next: SlotCode[]) {
    slots = next
    if (following) {
      typed = null
    }
  }

  function reset() {
    slots = []
    typed = null
    refusal = ''
    step = 'shape'
    moves = {}
    added = []
    seeded = false
  }

  /** On to Move players, pre-filled with the suggested pairings. */
  async function toMove() {
    added = shapeChange(slotsOf(change!.save, change!.formationId), slots).added
    moves = Object.fromEntries(
      suggestPairings(
        displaced.map((d) => d.code),
        added,
      ),
    )
    step = 'move'
    await tick()
    document.getElementById(`move-${displaced[0].code}`)?.focus()
  }

  function save(event: SubmitEvent) {
    event.preventDefault()
    if (problem !== null) {
      return
    }
    if (step === 'shape' && displaced.length > 0) {
      void toMove()
      return
    }
    const result = change === null ? onsave!(name, slots) : change.apply(slots, pairings)
    if (result.ok) {
      open = false
      return
    }
    refusal =
      result.reason === 'reloading'
        ? 'The save is reloading. Save again in a moment.'
        : result.rejections.map((r) => r.message).join(' ')
  }
</script>

<!-- Reset once closed, so the fields don't blank while the dialog fades out. -->
<Dialog.Root bind:open onOpenChangeComplete={(next) => next || reset()}>
  <!-- Move players is a few short rows, and a scrolling dialog would clip
       their selects' lists. -->
  <Dialog.Content
    class={['content-start gap-5 sm:max-w-lg', step === 'shape' && 'max-h-[90vh] overflow-y-auto']}
  >
    <Dialog.Header>
      <Dialog.Title
        >{change === null
          ? 'New formation'
          : step === 'move'
            ? 'Move players'
            : 'Change shape'}</Dialog.Title
      >
      <Dialog.Description>
        {#if step === 'move'}
          {`Pick where the players on ${displaced.length === 1 ? 'the position' : 'each position'} leaving the shape go. They keep their order.`}
        {:else}
          Start from a preset or pick eleven positions, one of them GK.
        {/if}
      </Dialog.Description>
    </Dialog.Header>
    <form onsubmit={save} novalidate class="grid gap-4">
      {#if step === 'move'}
        <MovePlayers {displaced} {added} bind:moves />
        {@const summary = nobodySummary(change!.save, change!.formationId, slots, pairings)}
        {#if summary}
          <p class="text-sm" role="status">{summary}</p>
        {/if}
      {:else}
        <div role="group" aria-label="Presets" class="flex flex-wrap gap-1.5">
          {#each PRESETS as preset (preset.name)}
            <Button
              type="button"
              size="sm"
              variant={matching === preset ? 'default' : 'outline'}
              aria-pressed={matching === preset}
              onclick={() => reshape([...preset.slots])}
            >
              {preset.name}
            </Button>
          {/each}
        </div>
        {#if change === null}
          <div class="grid gap-1.5">
            <Label for="formation-name">Name</Label>
            <Input
              id="formation-name"
              autocomplete="off"
              placeholder={gridName}
              bind:value={() => typed ?? gridName, (value) => (typed = value)}
            />
          </div>
        {/if}
        <PositionsGrid
          label="Positions"
          bind:value={() => slots, reshape}
          aria-describedby="formation-count"
        />
        <p id="formation-count" class="text-sm" role="status">
          <span class="font-semibold">{`${slots.length} of ${FORMATION_SIZE}`}</span>
          {#if problem}
            <span class="text-muted-foreground">{` · ${problem}`}</span>
          {/if}
        </p>
      {/if}
      {#if refusal}
        <p class="text-sm text-destructive" role="alert">{refusal}</p>
      {/if}
      <Dialog.Footer>
        {#if step === 'move'}
          <Button type="button" variant="outline" onclick={() => (step = 'shape')}>Back</Button>
          <Button type="submit">Change shape</Button>
        {:else if change !== null}
          <Button type="submit" disabled={problem !== null}
            >{displaced.length > 0 ? 'Next: move players' : 'Change shape'}</Button
          >
        {:else}
          <Button type="submit" disabled={problem !== null}>Save formation</Button>
        {/if}
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
