<!-- Local mode's replace confirm (ADR 0009 §10): a new or imported save
     replaces the one this browser keeps. It names what will be lost, offers
     *Export it first*, and points out that an account keeps both. Opens on
     Cancel, so a stray Enter keeps the save. -->
<script lang="ts">
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import DestructiveDialogContent from '#lib/components/DestructiveDialogContent.svelte'
  import type { ActiveSave } from './active-save.svelte'
  import { downloadFile } from './download'
  import { whatWillBeLost } from './replace'

  let {
    save,
    open = $bindable(false),
    action,
    onconfirm,
  }: {
    save: ActiveSave
    open?: boolean
    /** The confirm button's words, such as *Start a new save*. */
    action: string
    /** Does the replacing: `null` when done, or why it was not. */
    onconfirm: () => Promise<string | null>
  } = $props()

  let refusal: string | null = $state(null)
  let busy = $state(false)

  async function confirm(): Promise<void> {
    busy = true
    refusal = await onconfirm()
    busy = false
    if (refusal === null) {
      open = false
    }
  }
</script>

<AlertDialog.Root bind:open onOpenChange={() => (refusal = null)}>
  <!-- A failed replace can drop the save while the dialog animates closed. -->
  {#if save.current}
    {@const document = save.current.document}
    <DestructiveDialogContent {refusal} {action} disabled={busy} onconfirm={confirm}>
      {#snippet header()}
        <AlertDialog.Title>Replace your save?</AlertDialog.Title>
        <AlertDialog.Description>
          {`This browser keeps one save, so going on deletes ${whatWillBeLost(document)}. This can’t be undone.`}
        </AlertDialog.Description>
      {/snippet}
      <p class="text-sm text-muted-foreground">
        With an account, you can keep both saves. Without one, export this save first to keep a
        copy.
      </p>
      {#snippet secondaryAction()}
        <Button variant="outline" onclick={() => downloadFile(save.toFile())}>
          Export it first
        </Button>
      {/snippet}
    </DestructiveDialogContent>
  {/if}
</AlertDialog.Root>
