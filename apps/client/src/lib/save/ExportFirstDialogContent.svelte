<!-- A destructive dialog that offers *Export it first* (ADR 0031 §6). A page
     can't tell whether the browser kept a download or blocked it, so this
     names the file it sent and asks the user to check. -->
<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import DestructiveDialogContent from '#lib/components/DestructiveDialogContent.svelte'
  import type { ActiveSave } from './active-save.svelte'
  import { downloadFile } from './download'

  let {
    open,
    toFile,
    before,
    children,
    ...rest
  }: Omit<ComponentProps<typeof DestructiveDialogContent>, 'secondaryAction'> & {
    /** Whether the dialog is open: each opening starts again. */
    open: boolean
    toFile: ActiveSave['toFile']
    /** What the user is about to do, ending *before you …*. */
    before: string
  } = $props()

  /** The name of the file last sent to the browser. */
  let sent: string | null = $state(null)

  $effect.pre(() => {
    if (open) {
      sent = null
    }
  })

  function exportSave(): void {
    const file = toFile()
    downloadFile(file)
    sent = file.name
  }
</script>

<DestructiveDialogContent {...rest}>
  {@render children?.()}
  <!-- Always there, so a screen reader announces the line when it arrives. -->
  <p class="text-sm wrap-anywhere empty:sr-only" role="status">
    {#if sent !== null}
      {`Sent ${sent} to your browser. Check it’s in your downloads before you ${before}.`}
    {/if}
  </p>
  {#snippet secondaryAction()}
    <Button variant="outline" onclick={exportSave}>
      {sent === null ? 'Export it first' : 'Export again'}
    </Button>
  {/snippet}
</DestructiveDialogContent>
