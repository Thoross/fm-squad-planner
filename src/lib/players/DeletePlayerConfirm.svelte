<!-- Deleting a player, asked first (story 20): the confirm names every depth
     slot the player fills, or says there are none. Confirming deletes the
     player and those slots in one batch. Opened from the editor and from the
     squad screen's player panel. -->
<script lang="ts">
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { deletePlayer, depthSlotsOf, type SquadMember } from './squad.ts'

  let {
    member,
    open = $bindable(false),
    ondeleted,
  }: {
    member: SquadMember
    open?: boolean
    /** After the delete is made, with the confirm already closed. */
    ondeleted?: () => void
  } = $props()

  /** Why the delete was not made, under the confirm's question. */
  let refusal = $state('')
  let cancel: HTMLButtonElement | null = $state(null)

  const name = $derived(member.player.name)
  // Only ever opened over a loaded save.
  const slots = $derived(depthSlotsOf(activeSave.current!.document, member.player.id))

  /** What the confirm says the delete takes with it. */
  const consequence = $derived(
    slots.length === 0
      ? `${name} is in no depth slots.`
      : `${name} is also taken out of ${slots.length} depth ${slots.length === 1 ? 'slot' : 'slots'}: ${slots.map((slot) => slot.label).join(', ')}.`,
  )

  function remove() {
    const result = activeSave.edit(deletePlayer(activeSave.current!.document, member.player.id))
    if (result.ok) {
      open = false
      ondeleted?.()
      return
    }
    refusal =
      result.reason === 'reloading'
        ? 'The save is reloading. Delete again in a moment.'
        : result.rejections.map((r) => r.message).join(' ')
  }
</script>

<AlertDialog.Root bind:open onOpenChange={(next) => next || (refusal = '')}>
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
