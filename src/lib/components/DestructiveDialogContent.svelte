<script lang="ts">
  import type { Snippet } from 'svelte'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'

  let {
    header,
    children,
    secondaryAction,
    refusal,
    action,
    disabled,
    onconfirm,
  }: {
    header: Snippet
    children?: Snippet
    secondaryAction?: Snippet
    refusal?: string | null
    action: string
    disabled?: boolean
    onconfirm: () => void | Promise<void>
  } = $props()

  let cancel: HTMLButtonElement | null = $state(null)
</script>

<!-- Opens on Cancel so a stray Enter keeps the current state. -->
<AlertDialog.Content
  onOpenAutoFocus={(event) => {
    event.preventDefault()
    cancel?.focus()
  }}
>
  <AlertDialog.Header>
    {@render header()}
  </AlertDialog.Header>
  {@render children?.()}
  {#if refusal}
    <p class="text-sm text-destructive" role="alert">{refusal}</p>
  {/if}
  <AlertDialog.Footer>
    <AlertDialog.Cancel bind:ref={cancel}>Cancel</AlertDialog.Cancel>
    {@render secondaryAction?.()}
    <AlertDialog.Action variant="destructive" {disabled} onclick={onconfirm}>
      {action}
    </AlertDialog.Action>
  </AlertDialog.Footer>
</AlertDialog.Content>
