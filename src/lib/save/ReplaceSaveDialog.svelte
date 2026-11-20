<!-- Local mode's replace confirm (ADR 0009 §10): a new or imported save
     replaces the one this browser keeps. It names what will be lost, offers
     *Export it first*, and points out that an account keeps both. Opens on
     Cancel, so a stray Enter keeps the save. -->
<script lang="ts">
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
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

  let cancel: HTMLButtonElement | null = $state(null)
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
    <AlertDialog.Content
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        cancel?.focus()
      }}
    >
      <AlertDialog.Header>
        <AlertDialog.Title>Replace your save?</AlertDialog.Title>
        <AlertDialog.Description>
          {`This browser keeps one save, so going on deletes ${whatWillBeLost(save.current.document)}. This can’t be undone.`}
        </AlertDialog.Description>
      </AlertDialog.Header>
      <p class="text-sm text-muted-foreground">
        With an account, you can keep both saves. Without one, export this save first to keep a
        copy.
      </p>
      {#if refusal}
        <p class="text-sm text-destructive" role="alert">{refusal}</p>
      {/if}
      <AlertDialog.Footer>
        <AlertDialog.Cancel bind:ref={cancel}>Cancel</AlertDialog.Cancel>
        <Button variant="outline" onclick={() => downloadFile(save.toFile())}
          >Export it first</Button
        >
        <AlertDialog.Action variant="destructive" disabled={busy} onclick={confirm}>
          {action}
        </AlertDialog.Action>
      </AlertDialog.Footer>
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>
