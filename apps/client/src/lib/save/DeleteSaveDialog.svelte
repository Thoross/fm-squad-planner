<!-- *Delete…* on a row of `/saves` (ADR 0031 §2). The open save is at hand. Any
     other is loaded as the dialog opens, for the revision its delete carries,
     what it says will be lost, and *Export it first*. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    type LoadedSave,
    type SaveBundle,
    type SaveSummary,
  } from '@thoross/fm-squad-planner-shared'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import type { ActiveSave } from './active-save.svelte'
  import ExportFirstDialogContent from './ExportFirstDialogContent.svelte'
  import { inOneLine, refusalOf, type Refusal } from './refusal'
  import { summaryOf, whatWillBeLost } from './replace'
  import { exportSave } from './save-file'

  let {
    save,
    target,
    next,
    onclose,
    ondeleted,
  }: {
    save: ActiveSave
    /** The save to delete, or `null` while the dialog is closed. */
    target: SaveSummary | null
    /** The save that opens after the open one: `null` for setup, `undefined` if not known. */
    next: string | null | undefined
    onclose: () => void
    ondeleted: () => void
  } = $props()

  let loaded = $state.raw<LoadedSave | null>(null)
  let problem: string | null = $state(null)
  let loadFailed = $state(false)
  let deleting = $state(false)

  // As it was when the dialog opened: deleting the open save opens another.
  let isOpen = $state(false)
  let onlyHere = $state(false)
  const current = $derived(save.current?.document)
  const doc = $derived(
    isOpen ? (current?.save.id === target?.id ? current : undefined) : loaded?.document,
  )

  $effect.pre(() => {
    const id = target?.id
    untrack(() => {
      problem = null
      loaded = null
      loadFailed = false
      isOpen = id !== undefined && id === current?.save.id
      onlyHere = isOpen && save.mode === 'local'
      if (id !== undefined && !isOpen) {
        void load(id)
      }
    })
  })

  const whatNow = (refusal: Refusal | null): string =>
    refusal === null ? 'Check your connection and try again.' : inOneLine(refusal)

  const load = async (id: string): Promise<void> => {
    loadFailed = false
    problem = null
    try {
      const found = await save.loadOther(id)
      if (target?.id === id) {
        loaded = found
        if (found === null) {
          // Gone already, as after a delete that landed unconfirmed.
          ondeleted()
        }
      }
    } catch (error) {
      if (target?.id === id) {
        // A copy that changed elsewhere can't be deleted by its old revision.
        loaded = null
        loadFailed = true
        problem = `Couldn’t load this save, so it can’t be exported or deleted yet. ${whatNow(refusalOf(error))}`
      }
    }
  }

  const exportFile = () => exportSave($state.snapshot(doc) as SaveBundle, new Date())

  const confirm = async (): Promise<void> => {
    const { id } = target!
    deleting = true
    problem = null
    const result = await (isOpen ? save.deleteOpenSave(id) : save.deleteOther(id, loaded!.revision))
    if (result.outcome === 'changed' && !isOpen) {
      await load(id)
    }
    deleting = false
    if (result.outcome === 'deleted') {
      ondeleted()
    } else if (result.outcome === 'unconfirmed') {
      problem = `Couldn’t confirm that this save was deleted. ${whatNow(result.refusal)}`
    } else if (target !== null && !loadFailed) {
      problem =
        'This save has changed since you opened it, so nothing was deleted. The details above are up to date.'
    }
  }
</script>

<AlertDialog.Root bind:open={() => target !== null, (open) => !open && onclose()}>
  {#if target}
    <ExportFirstDialogContent
      open
      toFile={doc === undefined ? null : exportFile}
      before="delete"
      onreload={loadFailed ? () => load(target.id) : undefined}
      refusal={problem}
      action={deleting ? 'Deleting…' : 'Delete save'}
      disabled={!doc}
      sending={deleting}
      onconfirm={confirm}
    >
      {#snippet header()}
        <AlertDialog.Title>Delete this save?</AlertDialog.Title>
        <AlertDialog.Description>
          {`${doc ? whatWillBeLost(doc) : summaryOf(target)}, will be deleted from ${onlyHere ? 'this browser. It isn’t in your account, so this can’t be undone.' : 'your account. This can’t be undone.'}`}
        </AlertDialog.Description>
      {/snippet}
      {#if isOpen}
        <p class="text-sm">
          {`This is the save you have open.${next === undefined ? '' : next === null ? ' You’ll go to setup next.' : ` “${next}” will open next.`}`}
        </p>
      {:else if !doc && !loadFailed}
        <p class="text-sm text-muted-foreground" role="status">Loading this save…</p>
      {/if}
    </ExportFirstDialogContent>
  {/if}
</AlertDialog.Root>
