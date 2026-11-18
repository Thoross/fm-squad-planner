<!-- The grid dialog (ADR 0019 §§4, 7): the presets above the pitch grid, where
     picking one fills the grid; the Name field, which follows the grid until
     the user types in it; the "n of 11" count; and Save, refused until the set is eleven with one GK. Saving hands
     the name and set to `onsave`, which makes the edit; the dialog closes when
     it is made. Clearing Name (or leaving only spaces) returns it to
     following the grid: the field stays empty with the grid's name as its
     placeholder, that name is the one saved, and the next change to the grid
     fills the field again. -->
<script lang="ts">
  import { FORMATION_SIZE } from '@thoross/fm-squad-planner-shared'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as Dialog from '#lib/components/ui/dialog/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import { Label } from '#lib/components/ui/label/index.ts'
  import PositionsGrid from '#lib/design-system/PositionsGrid.svelte'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'
  import { PRESETS } from './presets.ts'
  import { formationName, presetMatching, shapeProblem } from './shape.ts'

  let {
    open = $bindable(false),
    onsave,
  }: {
    open?: boolean
    /** Make the edit for this name and set. */
    onsave: (name: string, slots: SlotCode[]) => EditResult
  } = $props()

  let slots: SlotCode[] = $state([])
  /** What is in Name since the user typed in it; `null` while the field shows the grid's name. */
  let typed = $state<string | null>(null)
  let refusal = $state('')

  const gridName = $derived(formationName(slots))
  /** An empty or blank Name follows the grid. */
  const following = $derived(typed === null || typed.trim() === '')
  const name = $derived(following ? gridName : typed!)
  const problem = $derived(shapeProblem(slots))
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
  }

  function save(event: SubmitEvent) {
    event.preventDefault()
    if (problem !== null) {
      return
    }
    const result = onsave(name, slots)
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
  <Dialog.Content class="max-h-[90vh] content-start gap-5 overflow-y-auto sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>New formation</Dialog.Title>
      <Dialog.Description
        >Start from a preset or pick eleven positions, one of them GK.</Dialog.Description
      >
    </Dialog.Header>
    <form onsubmit={save} novalidate class="grid gap-4">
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
      <div class="grid gap-1.5">
        <Label for="formation-name">Name</Label>
        <Input
          id="formation-name"
          autocomplete="off"
          placeholder={gridName}
          bind:value={() => typed ?? gridName, (value) => (typed = value)}
        />
      </div>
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
      {#if refusal}
        <p class="text-sm text-destructive" role="alert">{refusal}</p>
      {/if}
      <Dialog.Footer>
        <Button type="submit" disabled={problem !== null}>Save formation</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
