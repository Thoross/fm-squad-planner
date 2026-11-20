<!-- Squad import (ADRs 0014, 0016): pick a canonical CSV or JSON file, review
     every row against the squad, and commit. An unreadable file is refused
     whole; a bad value stays a rejection on its own row. The review lasts only
     while you're here, so leaving with one uncommitted asks first (ADR 0014
     §2). -->
<script lang="ts">
  import { beforeNavigate, goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import type { ImportFileError } from '@thoross/fm-squad-planner-shared/import-format'
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.ts'
  import * as Field from '#lib/components/ui/field/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import ImportReview from '#lib/import/ImportReview.svelte'
  import { ADAPTERS, decodeFile, type ParsedFile } from '#lib/import/decode.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { showNoticeOnArrival } from '#lib/shell/arrival.ts'

  const ACCEPT = ADAPTERS.flatMap((a) => a.extensions).join(',')

  let parsed: ParsedFile | null = $state(null)
  let errors: readonly ImportFileError[] = $state([])
  /** Where a navigation was headed when it stopped to ask about the review. */
  let leavingTo: URL | null = $state(null)
  let discarded = false

  async function pick(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const file = event.currentTarget.files?.[0]
    if (file === undefined) {
      return
    }
    const decoded = await decodeFile(file)
    parsed = decoded.ok ? decoded.file : null
    errors = decoded.ok ? [] : decoded.errors
  }

  beforeNavigate((navigation) => {
    if (parsed === null || discarded) {
      return
    }
    navigation.cancel()
    // Closing the tab or leaving the site: the browser asks on its own.
    if (navigation.type !== 'leave' && navigation.to !== null) {
      leavingTo = navigation.to.url
    }
  })

  function discard(): void {
    discarded = true
    // Where SvelteKit was already headed, so already resolved.
    // eslint-disable-next-line svelte/no-navigation-without-resolve
    void goto(leavingTo!)
  }

  function committed(notice: string): void {
    discarded = true
    showNoticeOnArrival(notice)
    void goto(resolve('/(app)/squad'))
  }
</script>

<h1>Import</h1>

{#if parsed === null}
  <Field.Field class="max-w-md">
    <Field.Label for="squad-file">Squad file</Field.Label>
    <Input id="squad-file" type="file" accept={ACCEPT} onchange={pick} />
    <Field.Description>A canonical CSV or JSON file of your squad.</Field.Description>
  </Field.Field>
  {#if errors.length > 0}
    <div role="alert" class="text-sm text-destructive">
      <p>This file can’t be imported:</p>
      <ul class="list-disc pl-5">
        {#each errors as error, i (i)}
          <li>{error.line === null ? error.message : `Line ${error.line}: ${error.message}`}</li>
        {/each}
      </ul>
    </div>
  {/if}
{:else}
  <ImportReview file={parsed} save={activeSave} oncommitted={committed} />
{/if}

<AlertDialog.Root open={leavingTo !== null} onOpenChange={(open) => !open && (leavingTo = null)}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Discard this import?</AlertDialog.Title>
      <AlertDialog.Description>
        Nothing from the file has been imported yet. Leaving loses the review, and you’d pick the
        file again.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Keep reviewing</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={discard}>Discard</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
