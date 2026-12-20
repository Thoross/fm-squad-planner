<!-- *Add player* on the squad screen: the add entry of the create form (ADR
     0006 §1). A dialog holds the one select over the active club's squad,
     whose Create row unfolds the form in place under it with the typed name
     (§7). Esc in the form comes back to the search and keeps a dirty draft,
     which the next Create restores (§5). The draft is dropped when the dialog
     closes or a save succeeds. A save is one edit to the active save: *Save
     player* closes the dialog, and *Save and add another player* opens a
     blank form in its place, so several players are added in one go. Given
     `positions`, it opens straight on the form with them; `onsave` lets a
     caller write more edits in the same batch. -->
<script lang="ts">
  import { tick } from 'svelte'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import PlayerDialog from '#lib/components/PlayerDialog.svelte'
  import { formatPositions } from '#lib/positions/notation.ts'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import CreatePlayerForm from './CreatePlayerForm.svelte'
  import { isDirty, type PlayerDraft } from './draft.ts'
  import type { PlayerWithPositions, SquadMember } from './squad.ts'

  let {
    squad,
    clubId,
    variant = 'default',
    label = 'Add a player…',
    positions,
    onsave = (added) =>
      activeSave.edit([
        { op: 'create', entity: 'player', row: added.player, positions: added.positions },
      ]),
  }: {
    squad: readonly SquadMember[]
    clubId: string
    /** The trigger's look; the depth chart's empty squad draws it outline. */
    variant?: 'default' | 'outline'
    label?: string
    /** The positions a new player starts with; given, the dialog opens on the form. */
    positions?: readonly SlotCode[]
    /** Write the new player: one edit to the active save. */
    onsave?: (added: PlayerWithPositions) => EditResult
  } = $props()

  const SEARCH_ID = 'add-player-search'

  const options = $derived(
    squad.map(({ player, positions }) => ({
      key: player.id,
      label: player.name,
      detail: formatPositions(positions),
    })),
  )

  /** A new contract runs to the season's end (FE 05). */
  const prefillOf = (name: string) => ({
    name,
    positions,
    wagePeriod: activeSave.wagePeriod,
    contractExpiry: activeSave.activeSeason?.end_date,
  })

  let open = $state(false)
  /** The name typed before Create, while the form is open. */
  let typedName: string | null = $state(null)
  let draft: PlayerDraft | null = $state(null)
  /** What the line under the search says. */
  let status = $state('')

  function reset() {
    typedName = null
    draft = null
    status = ''
  }

  /** Fold the form away and put focus back in the search. */
  async function closeFormToSearch() {
    typedName = null
    await tick()
    document.getElementById(SEARCH_ID)?.focus()
  }

  /** Create opens the form afresh, even over one already open, with the kept draft. */
  async function create(typed: string) {
    status = ''
    typedName = null
    await tick()
    typedName = typed
  }

  /** Esc in the form: back to the search, keeping a dirty draft. */
  function leaveForm() {
    if (!isDirty(draft!, prefillOf(typedName!))) {
      draft = null
    }
    status = draft === null ? '' : 'Your draft is kept. Choose Create to carry on.'
    void closeFormToSearch()
  }

  /** Save player closes the dialog; Save and add another opens a blank form. */
  function save(added: PlayerWithPositions, another: boolean): EditResult {
    const result = onsave(added)
    if (result.ok) {
      draft = null
      if (another) {
        void addAnother(added.player.name)
      } else {
        open = false
        reset()
      }
    }
    return result
  }

  async function addAnother(added: string) {
    await create('')
    status = `${added} added.`
  }

  /**
   * Picking someone already in the squad adds no one. The search binds no
   * value, so it has no × and only ever hands back a squad player's key.
   */
  function picked(key: string | null) {
    status = `${options.find((option) => option.key === key)!.label} is already in the squad.`
  }
</script>

{#snippet trigger(props: Record<string, unknown>)}
  <Button size="sm" {variant} {...props}>{label}</Button>
{/snippet}

<PlayerDialog
  bind:open
  {trigger}
  wide={typedName !== null}
  onclose={reset}
  onOpenAutoFocus={(event) => {
    event.preventDefault()
    if (positions) {
      void create('')
    } else {
      document.getElementById(SEARCH_ID)?.focus()
    }
  }}
>
  <Dialog.Header>
    <Dialog.Title>Add player</Dialog.Title>
    <Dialog.Description>
      Type a name.
      <!-- A link in look, as body links are; a button, since it opens the form. -->
      <button
        type="button"
        class="cursor-pointer text-(--accent) underline underline-offset-4 hover:decoration-2"
        onclick={() => create('')}
      >
        Create a new player
      </button>
    </Dialog.Description>
  </Dialog.Header>
  <div class="grid gap-2">
    <Select
      id={SEARCH_ID}
      label="Find or add a player"
      {options}
      bind:value={() => null, picked}
      {create}
    />
    <p class="text-sm text-muted-foreground" role="status">{status}</p>
  </div>
  {#if typedName !== null}
    <CreatePlayerForm
      entry="add"
      prefill={prefillOf(typedName)}
      {clubId}
      currency={activeSave.current!.document.save.display_currency}
      bind:draft
      onsave={save}
      onback={leaveForm}
    />
  {/if}
</PlayerDialog>
