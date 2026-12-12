<!-- *Undo Advance Season: Club A, 2027/28* (ADR 0004 §§2, 6; ADR 0009 §12),
     shown while the active club's undo exists. The undo batch is built over
     the settled save before the confirm, which names exactly what that batch
     removes, and that same batch is sent. Opens on Cancel, so a stray Enter
     keeps the season. -->
<script lang="ts">
  import type { Batch } from '@thoross/fm-squad-planner-shared'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import DestructiveDialogContent from '#lib/components/DestructiveDialogContent.svelte'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { returnText, undoAdvance, undoRemovals, undoText } from './undo.ts'

  let { save }: { save: ActiveSave } = $props()

  let open = $state(false)
  /**
   * The batch the confirm describes, and the words for it. Raw, so the batch
   * stays plain: the store clones it, and a reactive proxy can't be cloned.
   */
  let prepared: { batch: Batch; removes: string; back: string } | null = $state.raw(null)
  let refusal: string | null = $state(null)

  async function prepare(): Promise<void> {
    const doc = await save.settledDocument()
    const batch = undoAdvance(doc, save.snapshot!)
    prepared = {
      batch,
      removes: undoText(doc, undoRemovals(doc, batch)),
      back: returnText(doc, batch),
    }
    refusal = null
  }

  function undo(): void {
    const result = save.commit(prepared!.batch)
    if (result.ok) {
      open = false
    } else {
      refusal = 'The undo could not be made. Try again in a moment.'
    }
  }
</script>

{#if save.undoLabel}
  <AlertDialog.Root
    bind:open
    onOpenChange={(next) => {
      prepared = null
      if (next) {
        void prepare()
      }
    }}
  >
    <AlertDialog.Trigger>
      {#snippet child({ props })}
        <Button variant="outline" size="sm" {...props}>
          {`Undo Advance Season: ${save.undoLabel}`}
        </Button>
      {/snippet}
    </AlertDialog.Trigger>
    <DestructiveDialogContent {refusal} action="Undo" disabled={prepared === null} onconfirm={undo}>
      {#snippet header()}
        <AlertDialog.Title>Undo Advance Season?</AlertDialog.Title>
        {#if prepared}
          <AlertDialog.Description>{prepared.removes}</AlertDialog.Description>
          <p class="text-sm text-muted-foreground">{prepared.back}</p>
        {/if}
      {/snippet}
    </DestructiveDialogContent>
  </AlertDialog.Root>
{/if}
