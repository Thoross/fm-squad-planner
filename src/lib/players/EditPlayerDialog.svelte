<!-- A player opened from the squad screen: the create form's edit entry (ADR
     0006 §1) in a dialog, and delete as a separate, deliberate action beside
     it. Saving is one update to the active save and closes the dialog; Esc
     closes it with nothing saved. *Delete player…* asks first, and its
     confirm names every depth slot the player fills, or says there are none
     (story 20). Confirming deletes the player and those slots in one batch. -->
<script lang="ts">
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import CreatePlayerForm from './CreatePlayerForm.svelte'
  import type { PlayerDraft } from './draft.ts'
  import {
    deletePlayer,
    depthSlotsOf,
    type PlayerWithPositions,
    type SquadMember,
  } from './squad.ts'

  let {
    member,
    onclose,
  }: {
    /** The player being edited, as the squad list holds them. */
    member: SquadMember
    onclose: () => void
  } = $props()

  let open = $state(true)
  let confirming = $state(false)
  let draft: PlayerDraft | null = $state(null)
  /** Why the delete was not made, under the confirm's question. */
  let refusal = $state('')
  let cancel: HTMLButtonElement | null = $state(null)

  // svelte-ignore state_referenced_locally
  const prefill = { player: { player: member.player, positions: member.positions } }
  const name = $derived(member.player.name)
  // The squad screen opens the editor only over a loaded save.
  const slots = $derived(depthSlotsOf(activeSave.current!.document, member.player.id))

  /** What the confirm says the delete takes with it. */
  const consequence = $derived(
    slots.length === 0
      ? `${name} is in no depth slots.`
      : `${name} is also taken out of ${slots.length} depth ${slots.length === 1 ? 'slot' : 'slots'}: ${slots.map((slot) => slot.label).join(', ')}.`,
  )

  function close() {
    open = false
    onclose()
  }

  function save({ player, positions }: PlayerWithPositions): EditResult {
    const result = activeSave.edit([{ op: 'update', entity: 'player', row: player, positions }])
    if (result.ok) {
      close()
    }
    return result
  }

  function remove() {
    const result = activeSave.edit(deletePlayer(activeSave.current!.document, member.player.id))
    if (result.ok) {
      confirming = false
      close()
      return
    }
    refusal =
      result.reason === 'reloading'
        ? 'The save is reloading. Delete again in a moment.'
        : result.rejections.map((r) => r.message).join(' ')
  }
</script>

<Dialog.Root bind:open onOpenChange={(next) => next || onclose()}>
  <Dialog.Content
    class="max-h-[90vh] content-start gap-6 overflow-y-auto p-6 sm:max-w-2xl sm:p-8"
    onOpenAutoFocus={(event) => event.preventDefault()}
  >
    <Dialog.Header>
      <Dialog.Title>{`Edit ${name}`}</Dialog.Title>
      <Dialog.Description>Change anything FM reports for them.</Dialog.Description>
    </Dialog.Header>
    <CreatePlayerForm
      entry="edit"
      {prefill}
      clubId={member.player.club_id}
      bind:draft
      onsave={save}
      onback={close}
    />
    <!-- Outside the form, so no Enter there can reach it. -->
    <div class="border-t border-border pt-4">
      <Button variant="destructive" onclick={() => ((refusal = ''), (confirming = true))}>
        Delete player…
      </Button>
    </div>
  </Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={confirming}>
  <!-- Opens on Cancel, so a stray Enter keeps the player. -->
  <AlertDialog.Content
    onOpenAutoFocus={(event) => {
      event.preventDefault()
      cancel?.focus()
    }}
  >
    <AlertDialog.Header>
      <AlertDialog.Title>{`Delete ${name}?`}</AlertDialog.Title>
      <AlertDialog.Description>{`${consequence} This can’t be undone.`}</AlertDialog.Description>
    </AlertDialog.Header>
    {#if refusal}
      <p class="text-sm text-destructive" role="alert">{refusal}</p>
    {/if}
    <AlertDialog.Footer>
      <AlertDialog.Cancel bind:ref={cancel}>Cancel</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={remove}>Delete player</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
