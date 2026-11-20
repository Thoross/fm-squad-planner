<!-- Import a JSON save as a new save (ADR 0017 §4). The file is read and
     checked whole before anything is asked; only a valid one reaches local
     mode's replace confirm (ADR 0009 §10), and only when a save is held and the
     user hasn't already agreed to replace it. Used in save settings, and in
     setup, where there may be no save at all. Account mode's capacity check
     comes with ticket 32. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { activeSave } from './active-save.svelte'
  import ReplaceSaveDialog from './ReplaceSaveDialog.svelte'
  import { readSaveFile, refusalMessages } from './save-file'

  let {
    confirmed = false,
  }: {
    /** The user already agreed to replace the held save, as setup asks first. */
    confirmed?: boolean
  } = $props()

  let problems: readonly string[] = $state([])
  let pending: SaveBundle | null = null
  let confirming = $state(false)

  async function pick(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (file === undefined) {
      return
    }
    const text = await file.text()
    // Cleared, so picking the same file again reads it again.
    input.value = ''
    const read = readSaveFile(text)
    if (!read.ok) {
      problems = refusalMessages(read)
      return
    }
    problems = []
    pending = read.bundle
    if (activeSave.current !== null && !confirmed) {
      confirming = true
      return
    }
    const refusal = await store()
    problems = refusal === null ? [] : [refusal]
  }

  /** Store the pending save, replacing any held one: `null` when done, or why not. */
  async function store(): Promise<string | null> {
    const held = activeSave.current !== null
    const result = await activeSave.replaceSave(pending!)
    if (result.ok) {
      await goto(resolve('/(app)'))
      return null
    }
    if (activeSave.replaceFailed !== null) {
      // The old save went with the delete: setup explains. "Try again" here
      // would say nothing was lost.
      return null
    }
    if (!held) {
      return 'The imported save couldn’t be stored. Try again.'
    }
    return result.reason === 'conflict'
      ? 'Your save was changed in another tab, so nothing was replaced. Try again.'
      : 'Your save couldn’t be replaced. Try again.'
  }
</script>

<Field.Field>
  <Field.Label for="import_save">Import a save</Field.Label>
  <Input id="import_save" type="file" accept=".json,application/json" onchange={pick} />
  <Field.Description>An imported file always starts a new save.</Field.Description>
</Field.Field>
{#if problems.length > 0}
  <Alert.Root variant="destructive">
    <Alert.Title>This file can’t be imported:</Alert.Title>
    <Alert.Description>
      <ul class="list-disc pl-5">
        {#each problems as problem, index (index)}
          <li>{problem}</li>
        {/each}
      </ul>
    </Alert.Description>
  </Alert.Root>
{/if}

<ReplaceSaveDialog
  save={activeSave}
  bind:open={confirming}
  action="Import and replace"
  onconfirm={store}
/>
