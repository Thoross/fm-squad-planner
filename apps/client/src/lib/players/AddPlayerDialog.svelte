<!-- *Add player*: the add entry of the create form (ADR 0006 §1) in a dialog,
     open on a blank form with focus on Name. Esc and Cancel close it and drop
     what was typed. A save is one edit to the active save: *Save player*
     closes the dialog, and *Save and add another* opens a blank form in its
     place, so several players are added in one go. `positions` start the form
     off, and `onsave` lets a caller write more edits in the same batch. -->
<script lang="ts">
  import { tick } from 'svelte'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import PlayerDialog from '#lib/components/PlayerDialog.svelte'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import CreatePlayerForm from './CreatePlayerForm.svelte'
  import type { PlayerDraft } from './draft.ts'
  import { squadOf, type PlayerWithPositions } from './squad.ts'

  let {
    open = $bindable(false),
    clubId,
    variant = 'default',
    label = 'Add a player…',
    positions,
    onsave = (added) =>
      activeSave.edit([
        { op: 'create', entity: 'player', row: added.player, positions: added.positions },
      ]),
  }: {
    open?: boolean
    clubId: string
    /** The trigger's look; the depth chart's empty squad draws it outline. */
    variant?: 'default' | 'outline'
    label?: string
    /** The positions a new player starts with. */
    positions?: readonly SlotCode[]
    /** Write the new player: one edit to the active save. */
    onsave?: (added: PlayerWithPositions) => EditResult
  } = $props()

  let draft: PlayerDraft | null = $state(null)
  let formShown = $state(false)
  /** Who Save and add another just added. */
  let status = $state('')

  const reset = () => {
    formShown = false
    draft = null
    status = ''
  }

  const close = () => {
    open = false
    reset()
  }

  /** Clears the status first, so adding a namesake is announced too. */
  const addAnother = async (added: string) => {
    reset()
    await tick()
    formShown = true
    status = `${added} added.`
  }

  const save = (added: PlayerWithPositions, another: boolean): EditResult => {
    const result = onsave(added)
    if (result.ok) {
      if (another) {
        void addAnother(added.player.name)
      } else {
        close()
      }
    }
    return result
  }
</script>

{#snippet trigger(props: Record<string, unknown>)}
  <Button size="sm" {variant} {...props}>{label}</Button>
{/snippet}

<!-- The form focuses Name itself as it mounts, so it mounts only once the
     dialog has noted the trigger, to give focus back to on closing. -->
<PlayerDialog
  bind:open
  {trigger}
  wide
  onclose={reset}
  onOpenAutoFocus={(event) => {
    event.preventDefault()
    formShown = true
  }}
>
  <Dialog.Header>
    <Dialog.Title>Add player</Dialog.Title>
    <!-- Always there, so a screen reader announces the text when it comes. -->
    <p class="text-sm text-muted-foreground empty:sr-only" role="status">{status}</p>
  </Dialog.Header>
  <!-- Gone as soon as the dialog closes, so a second Enter can't save again
       while it animates out. -->
  {#if formShown}
    <!-- A new contract runs to the season's end (FE 05). -->
    <CreatePlayerForm
      entry="add"
      prefill={{
        positions,
        wagePeriod: activeSave.wagePeriod,
        contractExpiry: activeSave.activeSeason?.end_date,
      }}
      {clubId}
      squad={squadOf(activeSave.current!.document, clubId)}
      currency={activeSave.current!.document.save.display_currency}
      bind:draft
      onsave={save}
      onback={close}
    />
  {/if}
</PlayerDialog>
