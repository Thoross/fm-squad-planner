<!-- Squad import (ADRs 0014, 0016, 0022): pick a canonical CSV or JSON file,
     or paste the JSON an AI returned for the copied prompt, then review
     every row against the squad, and commit. An unreadable file is refused
     whole; a bad value stays a rejection on its own row. The review lasts only
     while you're here, so leaving with one uncommitted asks first (ADR 0014
     §2). -->
<script lang="ts">
  import { beforeNavigate, goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import type { ImportFileError } from '@thoross/fm-squad-planner-shared/import-format'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Textarea } from '@thoross/fm-squad-planner-design-system/ui/textarea'
  import ImportReview from '#lib/import/ImportReview.svelte'
  import { ADAPTERS, decodeFile, type ParsedFile } from '#lib/import/decode.ts'
  import { pastedFile } from '#lib/import/paste.ts'
  import { IMPORT_PROMPT } from '#lib/import/prompt.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { showNoticeOnArrival } from '#lib/shell/arrival.ts'

  const ACCEPT = ADAPTERS.flatMap((a) => a.extensions).join(',')

  let parsed: ParsedFile | null = $state(null)
  let errors: readonly ImportFileError[] = $state([])
  /** What the refusal names: the picked file or the pasted text. */
  let refusedSubject = $state('This file')
  let pasted = $state('')
  let copyOutcome: 'copied' | 'blocked' | null = $state(null)
  /** Where a navigation was headed when it stopped to ask about the review. */
  let leavingTo: URL | null = $state(null)
  let discarded = false

  async function pick(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const file = event.currentTarget.files?.[0]
    if (file === undefined) {
      return
    }
    await startReview(file, 'This file')
  }

  async function reviewPasted(): Promise<void> {
    await startReview(pastedFile(pasted), 'The pasted text')
  }

  /** Decode `file` and review it, or refuse it whole, naming it as `subject`. */
  async function startReview(file: File, subject: string): Promise<void> {
    const decoded = await decodeFile(file)
    parsed = decoded.ok ? decoded.file : null
    errors = decoded.ok ? [] : decoded.errors
    refusedSubject = subject
  }

  async function copyPrompt(): Promise<void> {
    try {
      await navigator.clipboard.writeText(IMPORT_PROMPT)
      copyOutcome = 'copied'
    } catch {
      copyOutcome = 'blocked'
    }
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

<svelte:head>
  <title>Import · FM Squad Planner</title>
</svelte:head>

{#if parsed === null}
  <h1>Import</h1>
  <p class="max-w-prose text-sm text-muted-foreground">
    From FM: screenshot your squad view and starting lineup, give them to an AI with the copied
    prompt, then paste its answer here or pick the file it made.
  </p>
  <!-- The three inputs side by side (ADR 0022 §§2, 4), stacking when narrow. -->
  <div class="grid max-w-4xl items-start gap-6 md:grid-cols-2">
    <div class="flex flex-col gap-3">
      <Field.Field>
        <Field.Label for="squad-file">Squad file</Field.Label>
        <Input id="squad-file" type="file" accept={ACCEPT} onchange={pick} />
        <Field.Description>A canonical CSV or JSON file of your squad.</Field.Description>
      </Field.Field>
      <div class="flex flex-wrap items-center gap-3">
        <Button variant="outline" onclick={copyPrompt}>Copy prompt</Button>
        <p class="text-sm text-muted-foreground" role="status">
          {#if copyOutcome === 'copied'}
            Prompt copied.
          {:else if copyOutcome === 'blocked'}
            Couldn’t copy the prompt. Your browser blocked the clipboard.
          {/if}
        </p>
      </div>
    </div>
    <div class="flex flex-col items-start gap-3">
      <Field.Field>
        <Field.Label for="pasted">Paste the AI’s answer</Field.Label>
        <Textarea id="pasted" bind:value={pasted} rows={6} class="font-mono" />
        <Field.Description>The JSON it returned. A wrapping code fence is fine.</Field.Description>
      </Field.Field>
      <Button disabled={pasted.trim() === ''} onclick={reviewPasted}>Review pasted JSON</Button>
    </div>
  </div>
  {#if errors.length > 0}
    <div role="alert" class="text-sm text-destructive">
      <p>{`${refusedSubject} can’t be imported:`}</p>
      <ul class="list-disc pl-5">
        {#each errors as error, i (i)}
          <li>{error.line === null ? error.message : `Line ${error.line}: ${error.message}`}</li>
        {/each}
      </ul>
      {#if refusedSubject === 'The pasted text' && errors.some( (e) => e.message.startsWith('Not valid JSON') )}
        <!-- The decoder's reason is a parser's; this says what to do about it. -->
        <p class="mt-2">
          {'Paste only the JSON, from its first { to its last }, without the AI’s words around it.'}
        </p>
      {/if}
    </div>
  {/if}
{:else}
  <ImportReview
    file={parsed}
    save={activeSave}
    oncommitted={committed}
    onstartagain={() => (parsed = null)}
  />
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
