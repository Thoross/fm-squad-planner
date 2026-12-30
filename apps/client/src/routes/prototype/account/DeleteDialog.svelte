<!-- PROTOTYPE: the delete dialog (ADR 0026 §7). Nothing is downloaded or deleted. -->
<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check'
  import XIcon from '@lucide/svelte/icons/x'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Spinner } from '@thoross/fm-squad-planner-design-system/ui/spinner'
  import { BROWSER_SAVE, EMAIL, SAVES, type Go, type State } from './states.ts'

  let { state: at, go, later }: { state: State; go: Go; later: Go } = $props()

  let typed = $state('')
  let download = $state(true)
  let alsoBrowser = $state(false)
  let hasBrowser = $state(false)
  let noSaves = $state(false)

  const open = $derived(at === 'delete' || at.startsWith('delete-'))
  const STARTS: readonly State[] = ['card', 'delete', 'delete-no-saves', 'delete-browser-save']

  // Jumping to a later state fills in what the user would have done to reach it.
  $effect.pre(() => {
    if (STARTS.includes(at)) {
      typed = ''
      download = true
      alsoBrowser = false
      hasBrowser = at === 'delete-browser-save'
      noSaves = at === 'delete-no-saves'
    } else if (open) {
      typed = EMAIL
    }
  })

  const loading = $derived(at === 'delete-loading' || at === 'delete-waking')
  const loadFailed = $derived(at === 'delete-load-failed')
  const loaded = $derived(!loading && !loadFailed)
  const busy = $derived(
    at === 'delete-saving' || at === 'delete-downloading' || at === 'delete-deleting',
  )
  const files = $derived([...(noSaves ? [] : SAVES), ...(alsoBrowser ? [BROWSER_SAVE] : [])])
  const exported = $derived(
    at === 'delete-downloaded' ||
      ((at === 'delete-deleting' || at === 'delete-unconfirmed') && download && files.length > 0),
  )
  const downloads = $derived(download && files.length > 0 && !exported)
  const matches = $derived(typed.trim().toLowerCase() === EMAIL)
  const showFiles = $derived(
    exported || at === 'delete-downloading' || at === 'delete-download-failed',
  )
  const label = $derived(
    at === 'delete-saving'
      ? 'Saving your changes…'
      : at === 'delete-downloading'
        ? `Downloading 2 of ${files.length}…`
        : at === 'delete-deleting'
          ? 'Deleting…'
          : downloads
            ? 'Download copies'
            : 'Delete account',
  )

  const fileState = (index: number): 'done' | 'now' | 'failed' | 'waiting' => {
    if (exported || index === 0) {
      return 'done'
    }
    if (index > 1) {
      return 'waiting'
    }
    return at === 'delete-downloading' ? 'now' : 'failed'
  }

  const act = (): void => {
    if (downloads) {
      go('delete-downloading')
      later('delete-downloaded')
      return
    }
    const end: State = hasBrowser
      ? alsoBrowser
        ? 'deleted-both'
        : 'deleted-kept'
      : exported
        ? 'deleted-files'
        : 'deleted'
    go('delete-deleting')
    later(end)
  }
</script>

{#snippet problem(title: string, text: string)}
  <Alert.Root variant="destructive">
    <Alert.Title>{title}</Alert.Title>
    <Alert.Description>{text}</Alert.Description>
  </Alert.Root>
{/snippet}

<AlertDialog.Root bind:open={() => open, (next) => !next && !busy && go('card')}>
  <AlertDialog.Content
    trapFocus={false}
    class="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto text-sm data-[size=default]:max-w-md data-[size=default]:sm:max-w-md"
  >
    <AlertDialog.Header>
      <AlertDialog.Title>Delete account?</AlertDialog.Title>
      <AlertDialog.Description class="wrap-anywhere">
        {#if loading}
          {at === 'delete-waking'
            ? 'Waking up the server — this can take a few seconds'
            : 'Loading your saves…'}
        {:else if loaded}
          <strong class="text-foreground">{EMAIL}</strong>
          {noSaves ? '' : `and its ${SAVES.length} saves`} will be deleted for good.
        {/if}
      </AlertDialog.Description>
    </AlertDialog.Header>

    {#if loadFailed}
      {@render problem('Couldn’t load your saves', 'Nothing has been deleted.')}
    {/if}

    {#if loaded}
      <div class="grid gap-3">
        {#if files.length > 0}
          <Field.Field orientation="horizontal">
            <Checkbox id="download" bind:checked={download} disabled={busy || exported} />
            <Field.Label for="download">
              Download a copy of each save first ({files.length}
              {files.length === 1 ? 'file' : 'files'})
            </Field.Label>
          </Field.Field>
        {/if}
        {#if showFiles && download}
          <ul class="grid gap-1.5 pl-6" role="list">
            {#each files as file, index (file.file)}
              {@const step = fileState(index)}
              <li
                class={['flex items-center gap-2', step === 'waiting' && 'text-muted-foreground']}
              >
                <span class="grid size-4 shrink-0 place-items-center">
                  {#if step === 'done'}
                    <CheckIcon class="size-4 text-(--success)" aria-label="Downloaded" />
                  {:else if step === 'now'}
                    <Spinner class="size-4" />
                  {:else if step === 'failed'}
                    <XIcon class="size-4 text-destructive" aria-label="Failed" />
                  {/if}
                </span>
                <span class="wrap-anywhere">{file.file}</span>
              </li>
            {/each}
          </ul>
        {/if}
        {#if hasBrowser}
          <Field.Field orientation="horizontal">
            <Checkbox id="browser" bind:checked={alsoBrowser} disabled={busy || exported} />
            <Field.Content>
              <Field.Label for="browser">
                Also delete the save that’s only in this browser
              </Field.Label>
              <Field.Description>{BROWSER_SAVE.where}</Field.Description>
            </Field.Content>
          </Field.Field>
        {/if}
      </div>

      {#if at === 'delete-downloaded'}
        <Alert.Root>
          <Alert.Title>Check your downloads folder</Alert.Title>
          <Alert.Description>
            Make sure all {files.length} files are there before you delete. Your browser can block one
            without telling us.
          </Alert.Description>
        </Alert.Root>
      {:else if at === 'delete-undrained'}
        {@render problem(
          'Not deleted',
          '4 changes haven’t been saved, so your download would be missing them. Try again, or untick the download.',
        )}
      {:else if at === 'delete-download-failed'}
        {@render problem(
          `Couldn’t download ${files[1]?.name}`,
          'Nothing has been deleted. Try again, or untick the download.',
        )}
      {:else if at === 'delete-unconfirmed'}
        {@render problem('Couldn’t confirm', 'Try again; if it’s already gone, we’ll say so.')}
      {/if}

      <Field.Field>
        <Field.Label for="confirm" class="block font-normal wrap-anywhere">
          Type <strong>{EMAIL}</strong> to confirm
        </Field.Label>
        <Input
          id="confirm"
          bind:value={typed}
          disabled={busy}
          autocomplete="off"
          autocapitalize="none"
          spellcheck={false}
        />
      </Field.Field>
    {/if}

    <AlertDialog.Footer>
      <AlertDialog.Cancel disabled={busy}>Cancel</AlertDialog.Cancel>
      {#if loadFailed}
        <Button onclick={() => go('delete')}>Retry</Button>
      {:else}
        {#if at === 'delete-downloaded'}
          <Button
            variant="outline"
            onclick={() => {
              go('delete-downloading')
              later('delete-downloaded')
            }}
          >
            Download again
          </Button>
        {/if}
        <Button
          variant={downloads || loading ? 'default' : 'destructive'}
          disabled={!loaded || busy || !matches}
          onclick={act}
        >
          {label}
        </Button>
      {/if}
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
