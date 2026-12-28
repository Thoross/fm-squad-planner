<!-- The depth chart's two pickers (ADR 0007 §1): ADR 0005's one select in a
     modal that opens with its list already open. *Who plays DC #2?* passes
     `create`, which adds the Create row: it unfolds ADR 0006's form in place
     with the typed name and the slot's position, focus on Age, and Esc in the
     form comes back to the search keeping a dirty draft (§5). Esc on the
     closed select closes the modal, and focus goes back to the slot or squad
     row that opened it. -->
<script lang="ts">
  import { tick } from 'svelte'
  import type { WagePeriod } from '@thoross/fm-squad-planner-shared'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { Select, type SelectOption } from '@thoross/fm-squad-planner-design-system'
  import CreatePlayerForm from '#lib/players/CreatePlayerForm.svelte'
  import { isDirty, type PlayerDraft } from '#lib/players/draft.ts'
  import type { PlayerWithPositions } from '#lib/players/squad.ts'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'

  let {
    open = $bindable(false),
    title,
    label,
    options,
    onpick,
    returnFocus,
    create,
  }: {
    open?: boolean
    /** `Who plays DC #2?` or `Place Kai Havertz at…`. */
    title: string
    /** The select's label, for screen readers. */
    label: string
    options: readonly SelectOption[]
    onpick: (key: string) => void
    /** The id of the slot or squad row that opened the picker. */
    returnFocus: string
    /** The player picker's Create row: a new player straight into the slot. */
    create?: {
      readonly slotCode: SlotCode
      readonly clubId: string
      readonly squad: readonly PlayerWithPositions[]
      readonly currency: string
      /** The active season's end, where a new contract opens. */
      readonly seasonEnd: string | null
      /** A new player's wage period: the active season's. */
      readonly wagePeriod: WagePeriod
      readonly onsave: (added: PlayerWithPositions) => EditResult
    }
  } = $props()

  const SEARCH_ID = 'depth-picker-search'

  /** The name typed before Create, while the form is open. */
  let typedName: string | null = $state(null)
  let draft: PlayerDraft | null = $state(null)
  let status = $state('')

  const prefill = $derived(
    typedName === null
      ? null
      : {
          name: typedName,
          positions: [create!.slotCode],
          contractExpiry: create!.seasonEnd,
          wagePeriod: create!.wagePeriod,
        },
  )

  function reset() {
    typedName = null
    draft = null
    status = ''
  }

  /** Focus the search and open its list, as the picker opens. */
  async function openSearch() {
    await tick()
    const search = document.getElementById(SEARCH_ID)
    search?.focus()
    search?.click()
  }

  async function startCreate(typed: string) {
    status = ''
    typedName = null
    await tick()
    typedName = typed
  }

  /** Esc in the form: back to the search, keeping a dirty draft. */
  async function leaveForm() {
    if (!isDirty(draft!, prefill!)) {
      draft = null
    }
    status = draft === null ? '' : 'Your draft is kept. Choose Create to carry on.'
    typedName = null
    await tick()
    document.getElementById(SEARCH_ID)?.focus()
  }

  function saved(added: PlayerWithPositions): EditResult {
    const result = create!.onsave(added)
    if (result.ok) {
      open = false
      reset()
    }
    return result
  }

  /**
   * The search binds no value, so it has no × and only ever hands back an
   * option's key.
   */
  function picked(key: string | null) {
    // Closing from here never reaches `onOpenChange`, so the kept draft is
    // dropped here too (ADR 0006 §5).
    open = false
    reset()
    onpick(key!)
  }
</script>

<Dialog.Root bind:open onOpenChange={(next) => next || reset()}>
  <Dialog.Content
    class={[
      'max-h-[90vh] min-h-[min(30rem,90vh)] content-start gap-4 overflow-y-auto',
      // The create form's two columns, and the padding its footer is held in.
      create && prefill ? 'p-6 sm:max-w-5xl sm:p-8' : 'sm:max-w-xl',
    ]}
    onOpenAutoFocus={(event) => {
      event.preventDefault()
      void openSearch()
    }}
    onCloseAutoFocus={(event) => {
      event.preventDefault()
      document.getElementById(returnFocus)?.focus()
    }}
  >
    <Dialog.Header>
      <Dialog.Title>{title}</Dialog.Title>
    </Dialog.Header>
    <div class="grid gap-2">
      <Select
        id={SEARCH_ID}
        {label}
        hideLabel
        {options}
        bind:value={() => null, picked}
        create={create ? startCreate : undefined}
      />
      <p class="text-sm text-muted-foreground" role="status">{status}</p>
    </div>
    {#if create && prefill}
      <CreatePlayerForm
        entry="add"
        {prefill}
        clubId={create.clubId}
        squad={create.squad}
        currency={create.currency}
        bind:draft
        onsave={saved}
        onback={leaveForm}
      />
    {/if}
  </Dialog.Content>
</Dialog.Root>
