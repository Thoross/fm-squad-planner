<!-- Import a JSON save as a new save (ADR 0017 §4). The file is read and
     checked whole before anything is asked; only a valid one reaches local
     mode's replace confirm (ADR 0009 §10), and only when a save is held and the
     user hasn't already agreed to replace it. Used in save settings, and in
     setup as *Restore from a file…*, where there may be no save at all and the
     page shows the refusal. In an account the save joins the others, so nothing
     is asked; `/saves` gives its own button and shows what went wrong. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import ProblemsAlert from '#lib/components/ProblemsAlert.svelte'
  import { activeSave } from './active-save.svelte'
  import ReplaceSaveDialog from './ReplaceSaveDialog.svelte'
  import { inOneLine, unsavedRefusal, type Refusal } from './refusal'
  import { readSaveFile, refusalMessages } from './save-file'

  let {
    restore = false,
    trigger,
    problems = $bindable([]),
    refusal = $bindable(null),
  }: {
    /** Setup's look: a *Restore from a file…* button; the page shows `problems`. */
    restore?: boolean
    /** Why the last file was refused, if it was. */
    problems?: readonly string[]
    /** `/saves`'s button, given what picks a file and whether one is being stored. */
    trigger?: Snippet<[pick: () => void, storing: boolean]>
    /** Why the account refused the save, where it gave a reason. */
    refusal?: Refusal | null
  } = $props()

  let picker: HTMLInputElement | null = $state(null)
  let pending: SaveBundle | null = null
  let confirming = $state(false)
  let storing = $state(false)

  async function pick(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (file === undefined) {
      return
    }
    const text = await file.text()
    // Cleared, so picking the same file again reads it again.
    input.value = ''
    refusal = null
    const read = readSaveFile(text)
    if (!read.ok) {
      problems = refusalMessages(read)
      return
    }
    problems = []
    pending = read.bundle
    if (activeSave.current !== null && activeSave.mode === 'local') {
      confirming = true
      return
    }
    storing = true
    const why = await store()
    storing = false
    problems = why === null ? [] : [why]
  }

  /** Store the pending save, replacing any held one: `null` when done, or why not. */
  async function store(): Promise<string | null> {
    const held = activeSave.current !== null && activeSave.mode === 'local'
    const result = await activeSave.importSave(pending!)
    if (result.ok) {
      await goto(resolve('/(app)'))
      return null
    }
    if (activeSave.replaceFailed !== null) {
      // The old save went with the delete: setup explains. "Try again" here
      // would say nothing was lost.
      return null
    }
    refusal = result.reason === 'unsaved' ? unsavedRefusal(activeSave) : (result.refusal ?? null)
    if (refusal !== null) {
      return trigger ? null : inOneLine(refusal)
    }
    if (!held) {
      return 'The imported save couldn’t be stored. Try again.'
    }
    return result.reason === 'conflict'
      ? 'Your save was changed in another tab, so nothing was replaced. Try again.'
      : 'Your save couldn’t be replaced. Try again.'
  }
</script>

<!-- A button picks the file, so the input stays out of the tab order. -->
{#snippet hiddenPicker()}
  <input
    bind:this={picker}
    class="sr-only"
    type="file"
    accept=".json,application/json"
    tabindex="-1"
    aria-hidden="true"
    onchange={pick}
  />
{/snippet}

{#if trigger}
  {@render trigger(() => picker?.click(), storing)}
  {@render hiddenPicker()}
{:else if restore}
  <div class="flex flex-col items-start gap-1">
    <Button variant="outline" disabled={storing} onclick={() => picker?.click()}>
      Restore from a file…
    </Button>
    <span class="text-xs text-muted-foreground">A restored file always starts a new save.</span>
    {@render hiddenPicker()}
  </div>
{:else}
  <Field.Field>
    <Field.Label for="import_save">Import a save</Field.Label>
    <Input id="import_save" type="file" accept=".json,application/json" onchange={pick} />
    <Field.Description>An imported file always starts a new save.</Field.Description>
  </Field.Field>
{/if}
{#if !restore && !trigger}
  <ProblemsAlert title="This file can’t be imported:" {problems} />
{/if}

<ReplaceSaveDialog
  save={activeSave}
  bind:open={confirming}
  action={restore ? 'Replace and restore' : 'Import and replace'}
  onconfirm={store}
/>
