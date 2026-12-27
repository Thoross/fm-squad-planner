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
    onreload,
    children,
    ...rest
  }: Omit<ComponentProps<typeof DestructiveDialogContent>, 'secondaryAction'> & {
    /** Whether the dialog is open: each opening starts again. */
    open: boolean
    /** `null` until the save has loaded. */
    toFile: ActiveSave['toFile'] | null
    /** What the user is about to do, ending *before you …*. */
    before: string
    /** The save couldn't be loaded: *Try again* takes the export's place. */
    onreload?: (() => void) | undefined
  } = $props()

  /** The name of the file last sent to the browser. */
  let sent: string | null = $state(null)

  $effect.pre(() => {
    if (open) {
      sent = null
    }
  })

  function exportSave(): void {
    const file = toFile!()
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
    {#if onreload}
      <Button variant="outline" onclick={onreload}>Try again</Button>
    {:else}
      <Button variant="outline" disabled={toFile === null || rest.sending} onclick={exportSave}>
        {sent === null ? 'Export it first' : 'Export again'}
      </Button>
    {/if}
  {/snippet}
</DestructiveDialogContent>
