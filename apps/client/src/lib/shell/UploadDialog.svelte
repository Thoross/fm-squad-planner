<!-- The upload prompt, its progress and its failures (ADR 0010 §§3, 7): one
     dialog over the app, whatever page is open. `storage/upload.svelte.ts`
     decides what it shows. Nothing closes it while the save is being sent. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { formatRejection } from '@thoross/fm-squad-planner-shared'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Spinner } from '@thoross/fm-squad-planner-design-system/ui/spinner'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { uploadText } from '#lib/season/undo-summary.ts'
  import type { Upload, UploadStep } from '#lib/storage/upload.svelte.ts'
  import ServerWait from './ServerWait.svelte'

  let {
    upload,
    save,
  }: {
    upload: Pick<Upload, 'step' | 'showing' | 'accept' | 'dismiss'>
    save: ActiveSave
  } = $props()

  let content: HTMLElement | null = $state(null)
  /** Never idle while `showing`. */
  const step = $derived(upload.step as Exclude<UploadStep, { kind: 'idle' }>)
  const kind = $derived(step.kind)

  // The button just pressed goes with its step, and focus must not go with it.
  $effect(() => {
    void kind
    content?.focus()
  })

  /** An upload takes the button that opened the dialog with it, so focus goes to the page. */
  const onCloseAutoFocus = async (): Promise<void> => {
    // As the dialog goes, `save` still reads as it was before.
    await tick()
    if (save.mode === 'account') {
      document.querySelector('main')?.focus({ preventScroll: true })
    }
  }
</script>

<AlertDialog.Root bind:open={() => upload.showing, (open) => !open && upload.dismiss()}>
  {#if upload.showing}
    <AlertDialog.Content
      bind:ref={content}
      class="wrap-anywhere"
      {onCloseAutoFocus}
      escapeKeydownBehavior={kind === 'sending' ? 'ignore' : 'close'}
    >
      {#if step.kind === 'asking'}
        {@const { document } = save.current!}
        {@const players = document.players.length}
        {@const undo = uploadText(document, save.snapshot)}
        <AlertDialog.Header>
          <AlertDialog.Title>Upload this save to your account?</AlertDialog.Title>
          <AlertDialog.Description>
            It’s only in this browser. Upload it to open it wherever you sign in.
          </AlertDialog.Description>
        </AlertDialog.Header>
        <div class="text-sm">
          <p class="font-semibold">{document.save.name}</p>
          <p class="text-muted-foreground">
            {[
              save.activeClub?.name,
              save.activeSeason?.label,
              `${players} ${players === 1 ? 'player' : 'players'}`,
            ]
              .filter((part) => part !== undefined)
              .join(' · ')}
          </p>
        </div>
        {#if undo !== null}
          <p class="text-sm">{`${undo}.`}</p>
        {/if}
        {#if step.room === 'checking'}
          <ServerWait waiting="Checking your account has room…" />
        {:else if step.room !== 'yes'}
          <Alert.Root variant="destructive">
            <Alert.Title>{step.room.title}</Alert.Title>
            <Alert.Description>{step.room.text}</Alert.Description>
          </Alert.Root>
        {/if}
        <AlertDialog.Footer>
          <AlertDialog.Cancel>Keep in this browser</AlertDialog.Cancel>
          {#if typeof step.room === 'string'}
            <AlertDialog.Action disabled={step.room === 'checking'} onclick={() => upload.accept()}>
              Upload
            </AlertDialog.Action>
          {/if}
        </AlertDialog.Footer>
      {:else if step.kind === 'sending'}
        <AlertDialog.Header>
          <AlertDialog.Title>
            {step.resuming ? 'Finishing your upload…' : `Uploading “${step.name}”…`}
          </AlertDialog.Title>
          <AlertDialog.Description class="flex items-center gap-2" role="status">
            <Spinner aria-hidden="true" />
            {step.stillTrying ? 'Still trying…' : 'Keep this tab open until it’s done.'}
          </AlertDialog.Description>
        </AlertDialog.Header>
      {:else}
        {@const { title, text, rejections = [], next } = step.failure}
        <!-- Focus is on the dialog already, so only an alert is read out. -->
        <div class="grid gap-4" role="alert">
          <AlertDialog.Header>
            <AlertDialog.Title>{title}</AlertDialog.Title>
            {#if text}
              <p class="text-sm text-muted-foreground">{text}</p>
            {/if}
          </AlertDialog.Header>
          {#if rejections.length > 0}
            <ul class="max-h-48 list-disc overflow-y-auto pl-5 text-sm">
              {#each rejections as rejection, index (index)}
                <li>{formatRejection(rejection)}</li>
              {/each}
            </ul>
          {/if}
          <AlertDialog.Description>Your save is still in this browser.</AlertDialog.Description>
        </div>
        <AlertDialog.Footer>
          <AlertDialog.Cancel>Close</AlertDialog.Cancel>
          {#if next !== null}
            <AlertDialog.Action onclick={() => upload.accept()}>
              {next === 'sign-in' ? 'Sign in' : 'Try again'}
            </AlertDialog.Action>
          {/if}
        </AlertDialog.Footer>
      {/if}
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>
