<!-- *Delete account…* (ADR 0026 §7): one dialog, whose one button downloads,
     then deletes. `account-deletion.svelte.ts` decides what it shows. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { session } from '#lib/auth/session.svelte.ts'
  import ServerWait from '#lib/shell/ServerWait.svelte'
  import { accountDeletion as deletion, saveLabel } from './account-deletion.svelte.ts'

  let cancel: HTMLButtonElement | null = $state(null)

  // A session that ends meanwhile has its own dialog.
  const showing = $derived(deletion.showing && !session.expired)
  const step = $derived(deletion.step)
  const busy = $derived(step !== null)
  const count = $derived(deletion.files.length)
  const saves = $derived(deletion.saves)

  const doomed = $derived.by(() => {
    if (saves?.length === 0) {
      return ''
    }
    const what =
      saves === null ? 'its saves' : saves.length === 1 ? 'its save' : `its ${saves.length} saves`
    return ` and ${what}`
  })

  const label = $derived.by(() => {
    switch (step?.kind) {
      case 'saving':
        return 'Saving your changes…'
      case 'downloading':
        return `Downloading ${step.at} of ${count}…`
      case 'deleting':
        return 'Deleting…'
      default:
        return deletion.downloads ? 'Download copies' : 'Delete account'
    }
  })

  const progressOf = (id: string): string => {
    if (deletion.sent.has(id)) {
      return 'Sent to browser'
    }
    if (step?.kind === 'downloading' && step.id === id) {
      return 'Downloading…'
    }
    return deletion.failedId === id ? 'Not downloaded' : 'Waiting'
  }
  const started = $derived(
    step?.kind === 'downloading' || deletion.sent.size > 0 || deletion.failedId !== null,
  )
</script>

<AlertDialog.Root bind:open={() => showing, (open) => !open && deletion.close()}>
  {#if showing}
    <!-- Opens on Cancel, as the other deletes do. -->
    <AlertDialog.Content
      class="max-h-[calc(100dvh-2rem)] overflow-y-auto data-[size=default]:sm:max-w-md"
      escapeKeydownBehavior={busy ? 'ignore' : 'close'}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        cancel?.focus()
      }}
    >
      <AlertDialog.Header>
        <AlertDialog.Title>Delete account?</AlertDialog.Title>
        <AlertDialog.Description class="wrap-anywhere">
          {#if deletion.email === null}Your account{:else}<strong>
              {deletion.email}
            </strong>{/if}{`${doomed} will be deleted for good.`}
        </AlertDialog.Description>
      </AlertDialog.Header>

      {#if deletion.loadFailed}
        <Alert.Root variant="destructive" role="alert">
          <Alert.Title>Couldn’t load your saves</Alert.Title>
          <Alert.Description>
            Nothing has been deleted. Check your connection, then retry.
          </Alert.Description>
        </Alert.Root>
      {:else}
        {#if deletion.downloaded && !busy && deletion.problem === null}
          <Alert.Root role="status">
            <Alert.Title>Check your downloads folder</Alert.Title>
            <Alert.Description>
              {count === 1
                ? 'Make sure the file is there before you delete. Your browser can block one without telling us.'
                : `Make sure all ${count} files are there before you delete. Your browser can block one without telling us.`}
            </Alert.Description>
          </Alert.Root>
        {/if}

        {#if saves === null}
          <ServerWait waiting="Loading your saves…" />
        {:else}
          {#if deletion.browser !== null}
            {@const { club_name, season_label } = deletion.browser}
            {@const where = [club_name, season_label].filter((part) => part !== null).join(' · ')}
            <Field.Field orientation="horizontal">
              <Checkbox
                id="also-browser"
                aria-describedby="also-browser-help"
                disabled={busy}
                bind:checked={deletion.alsoBrowser}
              />
              <Field.Content>
                <Field.Label for="also-browser" class="font-normal">
                  Also delete the save that’s only in this browser
                </Field.Label>
                <Field.Description id="also-browser-help" class="text-xs">
                  {where === '' ? '' : `${where}. `}It isn’t in your account.
                </Field.Description>
              </Field.Content>
            </Field.Field>
          {/if}

          {#if count > 0}
            <Field.Field orientation="horizontal">
              <Checkbox
                id="download-copies"
                aria-describedby={count > 1 && !started ? 'download-copies-help' : undefined}
                disabled={busy || deletion.downloaded}
                bind:checked={deletion.download}
              />
              <Field.Content>
                <Field.Label for="download-copies" class="font-normal">
                  {count === 1
                    ? 'Download a copy of your save first (1 file)'
                    : `Download a copy of each save first (${count} files)`}
                </Field.Label>
                {#if deletion.download && started}
                  <ul class="grid gap-1.5 text-xs" role="list">
                    {#each deletion.files as file (file.id)}
                      <li class="flex justify-between gap-4">
                        {#if deletion.downloaded}
                          <span class="wrap-anywhere">{deletion.sent.get(file.id)}</span>
                        {:else}
                          <span class="wrap-anywhere">{saveLabel(file)}</span>
                          <span class="shrink-0 text-muted-foreground">{progressOf(file.id)}</span>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                  {#if deletion.downloaded}
                    <div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onclick={() => deletion.downloadAgain()}
                      >
                        Download again
                      </Button>
                    </div>
                  {/if}
                {:else if deletion.download && count > 1}
                  <Field.Description id="download-copies-help" class="text-xs">
                    Your browser may ask to allow more than one download.
                  </Field.Description>
                {/if}
              </Field.Content>
            </Field.Field>
          {/if}
        {/if}

        <Field.Field>
          <Field.Label for="confirm-delete" class="block font-normal wrap-anywhere">
            Type <strong>{deletion.words}</strong> to confirm
          </Field.Label>
          <Input
            id="confirm-delete"
            autocomplete="off"
            autocapitalize="none"
            spellcheck={false}
            disabled={busy}
            bind:value={deletion.typed}
          />
        </Field.Field>
      {/if}

      {#if deletion.problem !== null}
        <Alert.Root variant="destructive" role="alert">
          <Alert.Title>{deletion.problem.title}</Alert.Title>
          <Alert.Description>{deletion.problem.text}</Alert.Description>
        </Alert.Root>
      {/if}
      <p class="sr-only" role="status">{busy ? label : ''}</p>

      <AlertDialog.Footer>
        <AlertDialog.Cancel bind:ref={cancel} disabled={busy}>Cancel</AlertDialog.Cancel>
        {#if deletion.loadFailed}
          <Button onclick={() => deletion.load()}>Retry</Button>
        {:else}
          <Button
            variant={deletion.downloads || step?.kind === 'saving' || step?.kind === 'downloading'
              ? 'default'
              : 'destructive'}
            disabled={!deletion.ready}
            onclick={() => deletion.confirm()}
          >
            {label}
          </Button>
        {/if}
      </AlertDialog.Footer>
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>
