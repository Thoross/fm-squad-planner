<!-- The tall dialog Add player and Sign a player share: a trigger, then room
     for a search and the create form that unfolds under it, which widens the
     dialog to fit its two columns. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'

  let {
    open = $bindable(false) /** jscpd:*/,
    onOpenAutoFocus,
    onclose,
    wide = false,
    trigger,
    children,
  }: {
    open?: boolean
    onOpenAutoFocus?: (event: Event) => void
    /** Runs whenever the dialog closes, however it was closed. */
    onclose: () => void
    /** While the create form is open. */
    wide?: boolean
    /** Spread `props` onto the button, so the button itself is the trigger. */
    trigger: Snippet<[Record<string, unknown>]>
    children: Snippet
  } = $props()
</script>

<Dialog.Root bind:open onOpenChange={(next) => next || onclose()}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      {@render trigger(props)}
    {/snippet}
  </Dialog.Trigger>
  <!-- Tall enough from the start for the search's list, so it never scrolls
       inside a short dialog; the form then grows it up to the viewport. -->
  <Dialog.Content
    class={[
      'max-h-[90vh] min-h-[min(34rem,90vh)] content-start gap-6 overflow-y-auto p-6 sm:p-8',
      wide ? 'sm:max-w-5xl' : 'sm:max-w-2xl',
    ]}
    {onOpenAutoFocus}
  >
    {@render children()}
  </Dialog.Content>
</Dialog.Root>
