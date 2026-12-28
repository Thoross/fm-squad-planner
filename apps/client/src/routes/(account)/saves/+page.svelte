<!-- The account's saves (ADR 0031): open one, delete any, start or import
     another, up to three. A save only this browser has always opens first (§1),
     so while there is one nothing here opens until it is uploaded or deleted. -->
<script lang="ts">
  import type { SaveSummary } from '@thoross/fm-squad-planner-shared'
  import { tick, untrack } from 'svelte'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import DestructiveDialogContent from '#lib/components/DestructiveDialogContent.svelte'
  import ProblemsAlert from '#lib/components/ProblemsAlert.svelte'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import DeleteSaveDialog from '#lib/save/DeleteSaveDialog.svelte'
  import ImportSave from '#lib/save/ImportSave.svelte'
  import { inOneLine, refusalOf, type Refusal } from '#lib/save/refusal.ts'
  import SaveRow from '#lib/save/SaveRow.svelte'
  import LoadingRows from '#lib/shell/LoadingRows.svelte'
  import ServerWait from '#lib/shell/ServerWait.svelte'
  import { nextSave } from '#lib/storage/selector.ts'
  import { upload } from '#lib/storage/upload.svelte.ts'

  /** Closes the way to a fourth early. The API is what refuses it (server ADR 0022 §1). */
  const MOST_SAVES = 3

  /** Why the last *Open* opened nothing. */
  type Refused =
    | { readonly why: 'unsaved'; readonly save: SaveSummary }
    | { readonly why: 'failed'; readonly save: SaveSummary; readonly refusal: Refusal | null }
    | { readonly why: 'deleted'; readonly save: SaveSummary }

  /** The save only this browser has, which is then the open one. */
  let browser = $state.raw<SaveSummary | null>(null)
  /** Oldest first, or `null` until the account has answered. */
  let account = $state.raw<readonly SaveSummary[] | null>(null)
  let listFailed = $state.raw<{ refusal: Refusal | null } | null>(null)
  let opening: string | null = $state(null)
  let refused = $state.raw<Refused | null>(null)
  let discarding = $state(false)
  let deleting = $state.raw<SaveSummary | null>(null)
  let importProblems: readonly string[] = $state([])
  let importRefusal: Refusal | null = $state(null)
  let heading: HTMLHeadingElement | null = $state(null)

  const openId = $derived(activeSave.current?.document.save.id)
  const openName = $derived(activeSave.current?.document.save.name)
  const full = $derived(account !== null && account.length >= MOST_SAVES)
  const count = $derived(`${account?.length} of ${MOST_SAVES} saves`)
  /** Why no save can be added, if none can. */
  const addBlocked = $derived.by((): string | null => {
    if (browser !== null) {
      return 'Upload or delete the save above before you start or import another.'
    }
    return full
      ? 'An account holds up to three saves. Delete one to start or import another.'
      : null
  })
  /** What opens once the open save is deleted, by boot's rule: `undefined` while not known. */
  const next = $derived(
    account === null
      ? undefined
      : (nextSave(account.filter((save) => save.id !== openId))?.name ?? null),
  )

  // With no save there is nothing to list: setup comes next (ADR 0031 §2).
  $effect(() => {
    if (activeSave.status === 'empty') {
      void goto(resolve('/new'), { replaceState: true })
    }
  })

  const listIfOpen = (): void => {
    if (activeSave.current !== null) {
      void list()
    }
  }

  // Again when the mode changes: an upload moves the browser's save to the account.
  $effect(() => {
    void activeSave.mode
    untrack(listIfOpen)
  })

  /** Counts what changes the list, so an answer from before the last of them is dropped. */
  let changes = 0

  /** Again on focus, since another tab or device may have changed the saves. */
  const list = async (): Promise<void> => {
    const change = ++changes
    listFailed = null
    try {
      // First, and by itself: it is there whatever the account answers (ADR 0031 §1).
      const local = await activeSave.browserSave()
      if (change === changes) {
        browser = local
      }
      const saves = await activeSave.listSaves()
      if (change === changes) {
        account = saves
      }
    } catch (error) {
      // A list already shown stays.
      if (change === changes && account === null) {
        listFailed = { refusal: refusalOf(error) }
      }
    }
  }

  const dropRow = (id: string): void => {
    changes++
    if (browser?.id === id) {
      browser = null
    }
    account = account?.filter((save) => save.id !== id) ?? null
  }

  const openSave = async (save: SaveSummary, discard = false): Promise<void> => {
    if (opening !== null) {
      return
    }
    refused = null
    opening = save.id
    const result = await activeSave.openSave(save.id, { discard })
    opening = null
    if (result.outcome === 'opened') {
      await goto(resolve('/(app)'))
      return
    }
    refused =
      result.outcome === 'failed'
        ? { why: 'failed', save, refusal: result.refusal }
        : { why: result.outcome, save }
    if (result.outcome === 'deleted') {
      dropRow(save.id)
    }
  }

  const deleted = async (): Promise<void> => {
    dropRow(deleting!.id)
    deleting = null
    refused = null
    // The button that opened the dialog went with its row.
    await tick()
    heading?.focus()
    // What opened next is the account's choice, and may be new to this list.
    listIfOpen()
  }

  /** A button that can't be used now stays focusable, so its reason can be read. */
  const blockedBy = (reasonId: string) => ({
    'aria-disabled': true,
    'aria-describedby': reasonId,
    class: 'cursor-not-allowed opacity-50',
  })
</script>

<svelte:head>
  <title>Saves · FM Squad Planner</title>
</svelte:head>

<!-- Not a list that failed: its Retry would go as it was clicked. -->
<svelte:window onfocus={() => account !== null && listIfOpen()} />

{#snippet deleteButton(save: SaveSummary)}
  <Button
    variant="ghost"
    aria-label={`Delete ${save.name}…`}
    disabled={opening !== null}
    onclick={() => (deleting = save)}
  >
    Delete…
  </Button>
{/snippet}

{#snippet accountRow(save: SaveSummary)}
  <SaveRow {save} open={save.id === openId}>
    {#snippet actions()}
      {#if browser}
        <Button variant="outline" aria-label={`Open ${save.name}`} {...blockedBy('account-count')}>
          Open
        </Button>
      {:else if save.id !== openId}
        <Button
          variant="outline"
          aria-label={opening === save.id ? undefined : `Open ${save.name}`}
          aria-disabled={opening !== null}
          onclick={() => openSave(save)}
        >
          {opening === save.id ? 'Opening…' : 'Open'}
        </Button>
      {/if}
      {@render deleteButton(save)}
    {/snippet}
  </SaveRow>
{/snippet}

{#snippet card(saves: readonly SaveSummary[])}
  {#if saves.length > 0}
    <ul
      class="divide-y divide-border rounded-lg border border-(--border-strong) bg-(--raised)"
      role="list"
    >
      {#each saves as save (save.id)}
        {@render accountRow(save)}
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet refusalAlert(title: string, text: string)}
  <Alert.Root variant="destructive">
    <Alert.Title>{title}</Alert.Title>
    <Alert.Description>{text}</Alert.Description>
  </Alert.Root>
{/snippet}

{#snippet openRefusal(problem: Refused)}
  {@const name = `“${problem.save.name}”`}
  {@const still = `“${openName}” is still open.`}
  <div class="grid gap-2">
    {#if problem.why === 'unsaved'}
      {@render refusalAlert(
        `Changes to “${openName}” haven’t been saved yet`,
        `Retry or discard them to open ${name}.`,
      )}
    {:else if problem.why === 'deleted'}
      {@render refusalAlert(`${name} was deleted on another device`, still)}
    {:else}
      {@render refusalAlert(
        `Couldn’t open ${name}`,
        `${still} ${problem.refusal === null ? 'Check your connection and try again.' : `${inOneLine(problem.refusal)}`}`,
      )}
    {/if}
    {#if problem.why !== 'deleted'}
      <div class="flex gap-2">
        <Button variant="outline" onclick={() => openSave(problem.save)}>Retry</Button>
        {#if problem.why === 'unsaved'}
          <Button variant="outline" onclick={() => (discarding = true)}>Discard changes…</Button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<h1 bind:this={heading} tabindex="-1" class="mb-2 font-heading text-xl font-semibold outline-none">
  Saves
</h1>

<div class="grid max-w-160 gap-4">
  {#if browser}
    {@const save = browser}
    <section class="mb-4 grid gap-4" aria-labelledby="browser-saves">
      <h2 id="browser-saves" class="font-heading text-base font-bold">Only in this browser</h2>
      <ul class="rounded-lg border border-(--border-strong) bg-(--raised)" role="list">
        <SaveRow {save} open>
          {#snippet note()}
            <p id="upload-note" class="text-xs">
              {full
                ? 'Your account already holds three saves. Delete one to upload this.'
                : 'Upload it to keep it in your account.'}
            </p>
          {/snippet}
          {#snippet actions()}
            <Button
              aria-label={`Upload ${save.name}`}
              {...full
                ? blockedBy('upload-note')
                : { 'aria-describedby': 'upload-note', onclick: () => upload.ask() }}
            >
              Upload
            </Button>
            {@render deleteButton(save)}
          {/snippet}
        </SaveRow>
      </ul>
    </section>
    <h2 class="font-heading text-base font-bold">In your account</h2>
  {/if}
  {#if listFailed !== null}
    {@render refusalAlert(
      listFailed.refusal?.title ?? 'Couldn’t load your saves',
      listFailed.refusal?.text ??
        'They’re still in your account. Check your connection, then retry.',
    )}
    <div><Button variant="outline" onclick={list}>Retry</Button></div>
  {:else if account === null}
    <ServerWait waiting="Loading your saves…" />
    <LoadingRows />
  {:else}
    {#if browser}
      <p id="account-count" class="text-sm text-muted-foreground">
        {`${count} in your account. Upload or delete the save above to open one of these.`}
      </p>
    {:else}
      <p class="text-sm text-muted-foreground">
        {`${count}. Your changes are saved before another one opens.`}
      </p>
    {/if}
    <!-- Always there, so a screen reader announces the line when it arrives. -->
    <p class="sr-only" role="status">
      {opening === null ? '' : `Opening “${account.find(({ id }) => id === opening)?.name}”…`}
    </p>
    {#if refused !== null}
      {@render openRefusal(refused)}
    {/if}
    {@render card(account)}

    <div class="grid gap-2">
      <div class="flex gap-2">
        {#if addBlocked !== null}
          <Button variant={browser ? 'outline' : 'default'} {...blockedBy('add-note')}>
            New save
          </Button>
        {:else}
          <Button href={resolve('/new')}>New save</Button>
        {/if}
        <ImportSave bind:problems={importProblems} bind:refusal={importRefusal}>
          {#snippet trigger(pick, storing)}
            {#if addBlocked !== null}
              <Button variant="outline" {...blockedBy('add-note')}>Import save…</Button>
            {:else}
              <Button variant="outline" disabled={storing} onclick={pick}>
                {storing ? 'Importing…' : 'Import save…'}
              </Button>
            {/if}
          {/snippet}
        </ImportSave>
      </div>
      <p id="add-note" class="text-xs text-muted-foreground">
        {addBlocked ?? 'An imported file always starts a new save.'}
      </p>
      {#if importRefusal !== null}
        {@render refusalAlert(importRefusal.title, importRefusal.text)}
      {/if}
      <ProblemsAlert title="This file can’t be imported:" problems={importProblems} />
    </div>
  {/if}
</div>

<DeleteSaveDialog
  save={activeSave}
  target={deleting}
  {next}
  onclose={() => (deleting = null)}
  ondeleted={deleted}
/>

<AlertDialog.Root bind:open={discarding}>
  {#if refused !== null}
    {@const { save } = refused}
    <DestructiveDialogContent
      action="Discard and open"
      onconfirm={() => {
        discarding = false
        return openSave(save, true)
      }}
    >
      {#snippet header()}
        <AlertDialog.Title>Discard your unsaved changes?</AlertDialog.Title>
        <AlertDialog.Description>
          {`Changes to “${openName}” that haven’t been saved will be lost, and “${save.name}” will open. This can’t be undone.`}
        </AlertDialog.Description>
      {/snippet}
    </DestructiveDialogContent>
  {/if}
</AlertDialog.Root>
