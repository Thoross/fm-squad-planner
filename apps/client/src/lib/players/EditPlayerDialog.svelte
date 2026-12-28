<!-- A player opened from the squad screen: the create form's edit entry (ADR
     0006 §1) in a dialog, with delete at the start of its footer, apart from
     the saves. Saving is one update to the active save and closes the dialog;
     Esc and Cancel close it with nothing saved. *Delete player…* is a plain
     button, so Enter in the form never reaches it, and it asks first,
     through `DeletePlayerConfirm`. -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import CreatePlayerForm from './CreatePlayerForm.svelte'
  import DeletePlayerConfirm from './DeletePlayerConfirm.svelte'
  import type { PlayerDraft } from './draft.ts'
  import type { PlayerWithPositions, SquadMember } from './squad.ts'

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
  // svelte-ignore state_referenced_locally
  const prefill = {
    player: { player: member.player, positions: member.positions },
    wagePeriod: activeSave.wagePeriod,
  }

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
</script>

<Dialog.Root bind:open onOpenChange={(next) => next || onclose()}>
  <Dialog.Content
    class="max-h-[90vh] content-start gap-6 overflow-y-auto p-6 sm:max-w-5xl sm:p-8"
    onOpenAutoFocus={(event) => event.preventDefault()}
  >
    <Dialog.Header>
      <Dialog.Title>Edit player</Dialog.Title>
      <Dialog.Description>
        Change anything FM reports for them. The squad, depth chart and limits update when you save.
      </Dialog.Description>
    </Dialog.Header>
    <CreatePlayerForm
      entry="edit"
      {prefill}
      clubId={member.player.club_id}
      squad={[]}
      currency={activeSave.current!.document.save.display_currency}
      bind:draft
      onsave={save}
      onback={close}
    >
      {#snippet footerStart()}
        <Button type="button" variant="outline" onclick={() => (confirming = true)}>
          Delete player…
        </Button>
      {/snippet}
    </CreatePlayerForm>
  </Dialog.Content>
</Dialog.Root>

<DeletePlayerConfirm {member} bind:open={confirming} ondeleted={close} />
