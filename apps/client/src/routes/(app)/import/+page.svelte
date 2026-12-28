<!-- Squad import (ADRs 0014, 0016, 0022): three numbered steps (Figma 39-2):
     copy the prompt, give an AI your screenshots, then paste the JSON it
     returned or pick a canonical CSV or JSON file. Then review
     every row against the squad, and commit. An unreadable file is refused
     whole; a bad value stays a rejection on its own row. The review lasts only
     while you're here, so leaving with one uncommitted asks first (ADR 0014
     §2). -->
<script lang="ts">
  import { beforeNavigate, goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import type { ImportFileError } from '@thoross/fm-squad-planner-shared/import-format'
  import { Icon } from '@thoross/fm-squad-planner-design-system'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Textarea } from '@thoross/fm-squad-planner-design-system/ui/textarea'
  import ImportReview from '#lib/import/ImportReview.svelte'
  import { ADAPTERS, decodeFile, type ParsedFile } from '#lib/import/decode.ts'
  import { pastedFile, pasteRefusal } from '#lib/import/paste.ts'
  import { IMPORT_PROMPT } from '#lib/import/prompt.ts'
  import { importReview } from '#lib/import/import-review.svelte.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { showNoticeOnArrival } from '#lib/shell/arrival.ts'

  const ACCEPT = ADAPTERS.flatMap((a) => a.extensions).join(',')

  let parsed: ParsedFile | null = $state(null)
  /** Why the picked file was refused whole. */
  let fileErrors: readonly ImportFileError[] = $state([])
  /** Why the pasted text was refused whole, as one sentence (Figma 41-2). */
  let pasteError: string | null = $state(null)
  let pasted = $state('')
  let copyOutcome: 'copied' | 'blocked' | null = $state(null)
  /** Where a navigation was headed when it stopped to ask about the review. */
  let leavingTo: URL | null = $state(null)

  $effect(() => {
    importReview.guarded = parsed !== null
    return () => (importReview.guarded = false)
  })

  function described(error: ImportFileError): string {
    return error.line === null ? error.message : `Line ${error.line}: ${error.message}`
  }

  async function pick(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const file = event.currentTarget.files?.[0]
    if (file === undefined) {
      return
    }
    const refusal = await startReview(file)
    fileErrors = refusal ?? []
  }

  async function reviewPasted(): Promise<void> {
    const refusal = await startReview(pastedFile(pasted))
    if (refusal !== null) {
      // The decoder's JSON reason is a parser's; this one says where and what to do.
      const reason = pasteRefusal(pasted)
      pasteError = `The pasted text can’t be imported. ${reason === null ? refusal.map(described).join(' ') : described(reason)}`
    }
  }

  /** Decode `file` and review it, clearing both refusals; what refused it, if anything. */
  async function startReview(file: File): Promise<readonly ImportFileError[] | null> {
    const decoded = await decodeFile(file)
    parsed = decoded.ok ? decoded.file : null
    fileErrors = []
    pasteError = null
    return decoded.ok ? null : decoded.errors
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
    if (!importReview.guarded) {
      return
    }
    navigation.cancel()
    importReview.onDiscard = null
    // Closing the tab or leaving the site: the browser asks on its own.
    if (navigation.type !== 'leave' && navigation.to !== null) {
      leavingTo = navigation.to.url
    }
  })

  function discard(): void {
    importReview.guarded = false
    if (importReview.onDiscard !== null) {
      importReview.onDiscard()
      return
    }
    // Where SvelteKit was already headed, so already resolved.
    // eslint-disable-next-line svelte/no-navigation-without-resolve
    void goto(leavingTo!)
  }

  function committed(notice: string): void {
    importReview.guarded = false
    showNoticeOnArrival(notice)
    void goto(resolve('/(app)/squad'))
  }
</script>

<svelte:head>
  <title>Import · FM Squad Planner</title>
</svelte:head>

{#snippet step(number: number, title: string)}
  <h2 class="flex items-center gap-2 font-heading text-base">
    <span
      class="grid size-6 shrink-0 place-items-center rounded-full border border-foreground text-xs"
      aria-hidden="true"
    >
      {number}
    </span>
    {`${title}`}
  </h2>
{/snippet}

{#if parsed === null}
  <h1>Import</h1>
  <p class="max-w-prose text-sm text-muted-foreground">
    Bring your squad over from FM, or update it. Nothing changes until you’ve reviewed every row and
    pressed Import.
  </p>
  <!-- Three numbered steps (Figma 39-2), stacking on a phone (75-2). -->
  <div class="grid max-w-6xl gap-4 lg:grid-cols-3">
    <Card.Root>
      <Card.Header>
        {@render step(1, 'Copy the prompt')}
        <Card.Description>
          It tells an AI exactly what file to make. It’s the same prompt every time.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-start gap-3">
        <!-- A glimpse of what Copy prompt copies; the button is what matters. -->
        <pre
          aria-hidden="true"
          class="max-h-24 w-full overflow-hidden rounded-md border border-input bg-muted mask-b-from-40% p-3 font-mono text-xs whitespace-pre-wrap text-muted-foreground">{IMPORT_PROMPT}</pre>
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
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        {@render step(2, 'Give it your screenshots')}
        <Card.Description>
          Start a chat with any AI, paste the prompt, and attach screenshots from FM.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <ul class="flex flex-col gap-2">
          <li class="flex gap-2">
            <Icon name="check" class="mt-0.5" />
            <span>
              <strong>Squad view</strong>, with as many columns as fit. Scroll and take more than
              one if the list is long.
            </span>
          </li>
          <li class="flex gap-2">
            <Icon name="check" class="mt-0.5" />
            <span>
              <strong>Starting lineup</strong>, from the tactics screen, so your eleven land on the
              depth chart.
            </span>
          </li>
          <li class="flex gap-2">
            <Icon name="circle-question-mark" class="mt-0.5 text-muted-foreground" />
            <span><strong>Registration</strong>, optional, for who counts as foreign.</span>
          </li>
        </ul>
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        {@render step(3, 'Bring back its answer')}
        <Card.Description>Paste the JSON it returned, or pick a file.</Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-start gap-4">
        <Field.Field data-invalid={pasteError !== null}>
          <Field.Label for="pasted">The AI’s answer</Field.Label>
          <Textarea
            id="pasted"
            bind:value={pasted}
            rows={4}
            class="font-mono"
            aria-invalid={pasteError !== null}
          />
          {#if pasteError === null}
            <Field.Description>A wrapping code fence is fine.</Field.Description>
          {:else}
            <Field.Error>{pasteError}</Field.Error>
          {/if}
        </Field.Field>
        <Button disabled={pasted.trim() === ''} onclick={reviewPasted}>Review pasted JSON</Button>
        <Field.Separator class="w-full *:data-[slot=field-separator-content]:bg-card">
          or
        </Field.Separator>
        <Field.Field data-invalid={fileErrors.length > 0}>
          <Field.Label for="squad-file">Squad file</Field.Label>
          <Input
            id="squad-file"
            type="file"
            accept={ACCEPT}
            onchange={pick}
            aria-invalid={fileErrors.length > 0}
          />
          {#if fileErrors.length === 0}
            <Field.Description>
              A canonical CSV or JSON file. Picking one starts the review.
            </Field.Description>
          {:else}
            <Field.Error>
              <p>This file can’t be imported:</p>
              <ul class="list-disc pl-5">
                {#each fileErrors as error, i (i)}
                  <li>{described(error)}</li>
                {/each}
              </ul>
            </Field.Error>
          {/if}
        </Field.Field>
      </Card.Content>
    </Card.Root>
  </div>
  <p class="text-sm text-muted-foreground">
    Making the file yourself? The file format lists every column and the values each one takes.
  </p>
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
