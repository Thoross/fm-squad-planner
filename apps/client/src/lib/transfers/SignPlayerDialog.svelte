<!-- *Sign a player* on the squad screen (ADR 0023 §6, ADR 0006 §1): a dialog
     holding the one select over the active season's outstanding targets.
     Choosing one unfolds the create form's sign entry under it, prefilled
     from the target. Esc in the form comes back to the picker, that flow's
     search, and keeps a dirty draft for that target until the dialog closes
     (ADR 0006 §5). Saving makes the player and marks the target signed in one
     batch, and closes the dialog. With no active season or nothing on the buy
     list, the dialog says so and points at the alternatives. -->
<script lang="ts">
  import { targetDisplay, type TransferPlanTarget } from '@thoross/fm-squad-planner-shared'
  import { tick } from 'svelte'
  import { resolve } from '$app/paths'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import PlayerDialog from '#lib/components/PlayerDialog.svelte'
  import CreatePlayerForm from '#lib/players/CreatePlayerForm.svelte'
  import { isDirty, type PlayerDraft } from '#lib/players/draft.ts'
  import { squadOf, type PlayerWithPositions } from '#lib/players/squad.ts'
  import { activeSave, type EditResult } from '#lib/save/active-save.svelte.ts'
  import { planOf } from './plan.ts'
  import { outstandingTargets, sign, signPrefill } from './sign.ts'

  let { clubId }: { clubId: string } = $props()

  const PICKER_ID = 'sign-player-picker'

  /** The squad screen always shows the active season (ADR 0009 §4). */
  const season = $derived(activeSave.activeSeason)
  const hasPlan = $derived(
    season !== null && planOf(activeSave.current!.document, season.id) !== null,
  )
  const targets = $derived(
    season === null ? [] : outstandingTargets(activeSave.current!.document, season.id),
  )
  const options = $derived(
    targets.map((target) => ({
      key: target.id,
      label: targetDisplay(target),
      // A named target's position, which its label doesn't already say.
      detail: target.name === null ? undefined : (target.position_group ?? undefined),
    })),
  )

  let open = $state(false)
  /** The target the form is open on. */
  let signing: TransferPlanTarget | null = $state(null)
  /** A dirty draft Esc kept, and the target it was for. */
  let kept: { targetId: string; draft: PlayerDraft } | null = $state(null)
  let draft: PlayerDraft | null = $state(null)
  /** What the line under the picker says. */
  let status = $state('')

  function reset() {
    signing = null
    kept = null
    draft = null
    status = ''
  }

  /** Choosing a target opens the form afresh on it, with its kept draft if any. */
  async function choose(key: string | null) {
    status = ''
    signing = null
    await tick()
    const target = targets.find((t) => t.id === key)!
    draft = kept?.targetId === target.id ? kept.draft : null
    signing = target
  }

  /** Esc in the form: back to the picker, keeping a dirty draft. */
  async function leaveForm() {
    const target = signing!
    const dirty = isDirty(draft!, signPrefill(target, activeSave.wagePeriod, season!.end_date))
    // One kept draft at a time; a clean look at another target leaves it be.
    if (dirty) {
      kept = { targetId: target.id, draft: draft! }
    } else if (kept?.targetId === target.id) {
      kept = null
    }
    status = dirty ? `Your draft for ${targetDisplay(target)} is kept. Choose it to carry on.` : ''
    signing = null
    draft = null
    await tick()
    document.getElementById(PICKER_ID)?.focus()
  }

  function save(signed: PlayerWithPositions): EditResult {
    const result = sign(
      (edits) => activeSave.edit(edits),
      activeSave.current!.document,
      signing!.id,
      signed,
    )
    if (result.ok) {
      open = false
      reset()
    }
    return result
  }
</script>

{#snippet trigger(props: Record<string, unknown>)}
  <Button variant="outline" size="sm" {...props}>Sign a player…</Button>
{/snippet}

<PlayerDialog
  bind:open
  {trigger}
  wide={signing !== null}
  onclose={reset}
  onOpenAutoFocus={(event) => {
    const picker = document.getElementById(PICKER_ID)
    if (picker !== null) {
      event.preventDefault()
      picker.focus()
    }
  }}
>
  <Dialog.Header>
    <Dialog.Title>Sign a player</Dialog.Title>
    {#if targets.length > 0}
      <Dialog.Description>Choose a target from the buy list.</Dialog.Description>
    {/if}
  </Dialog.Header>
  {#if season === null}
    <Dialog.Description>
      The club has no active season, so there is no buy list to sign from.
      <a href={resolve('/(app)/settings')} class="underline">Set one up in season settings</a>, or
      use Add player.
    </Dialog.Description>
  {:else if !hasPlan}
    <Dialog.Description>
      {`There is no transfer plan for ${season.label}, so there is no buy list to sign from.`}
      <a href={resolve('/(app)/transfers')} class="underline">Start one in the transfer plan</a>, or
      use Add player.
    </Dialog.Description>
  {:else if targets.length === 0}
    <Dialog.Description>
      {`Nobody is left to sign on the ${season.label} buy list.`}
      <a href={resolve('/(app)/transfers')} class="underline">Add targets in the transfer plan</a>,
      or use Add player.
    </Dialog.Description>
  {:else}
    <div class="grid gap-2">
      <!-- Bound to nothing, so it has no × and only ever hands back a
           target's key. -->
      <Select id={PICKER_ID} label="Target to sign" {options} bind:value={() => null, choose} />
      <p class="text-sm text-muted-foreground" role="status">{status}</p>
    </div>
    {#if signing !== null}
      <CreatePlayerForm
        entry="sign"
        prefill={signPrefill(signing, activeSave.wagePeriod, season!.end_date)}
        {clubId}
        squad={squadOf(activeSave.current!.document, clubId)}
        currency={activeSave.current!.document.save.display_currency}
        bind:draft
        onsave={save}
        onback={leaveForm}
      />
    {/if}
  {/if}
</PlayerDialog>
