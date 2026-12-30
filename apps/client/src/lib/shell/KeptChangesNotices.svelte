<!-- Changes kept from an ended session (ADR 0025 §4): one notice for each save
     that has to be opened before they can be sent, and one for each that was
     deleted elsewhere, which lost them. -->
<script lang="ts">
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import Toast from './Toast.svelte'

  let { save }: { save: ActiveSave } = $props()

  // While a save is still being opened, it may be the one they are for.
  const settled = $derived(save.status === 'ready' || save.status === 'empty')
  const waiting = $derived(
    settled ? save.kept.waiting.filter(({ id }) => id !== save.current?.document.save.id) : [],
  )
</script>

{#each save.kept.deleted as name (name)}
  <Toast ondismiss={() => (save.kept.deleted = save.kept.deleted.filter((n) => n !== name))}>
    {`“${name}” was deleted on another device, so your unsent changes couldn’t be saved.`}
  </Toast>
{/each}
{#each waiting as { id, name } (id)}
  <Toast ondismiss={() => save.kept.dismiss(id)}>
    {`Your unsent changes to “${name}” are kept. They’ll be saved when you next open it.`}
  </Toast>
{/each}
