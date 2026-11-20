<!-- *Take over a new club* (ADR 0009 §6, ADR 0019 §6): the club, its league,
     its first season and the tenure, the day the old tenure ends, and how
     the squad will start, sent as one batch. In a single-club save a confirm
     step comes first, saying the save becomes journeyman; the same batch sets
     it. The tenure follows the season start, and the leaving day the tenure,
     until edited. Afterwards the user goes where `/new` sends them. Opened by
     the header's club switcher or save menu, so it has no trigger. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { untrack } from 'svelte'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { DatePicker } from '@thoross/fm-squad-planner-design-system'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { CUSTOM_FORMATION } from '#lib/save/new-save.ts'
  import SquadStartField from '#lib/save/SquadStartField.svelte'
  import { openGridOnArrival } from '#lib/shell/arrival.ts'
  import { clubsInPost, takeOver, takeOverDefaults, type TakeOverFields } from './take-over.ts'

  let { save, open = $bindable(false) }: { save: ActiveSave; open?: boolean } = $props()

  // Set as the dialog opens, before its content first renders.
  let fields = $state<TakeOverFields>(null!)
  let confirmed = $state(false)
  let tenureEdited = false
  let leftEdited = false
  let problems: readonly string[] = $state([])

  /** The clubs whose tenure the take-over ends, by name, as the save stands. */
  const leavingNames = $derived(
    clubsInPost(save.current!.document)
      .map((c) => c.name)
      .join(' and '),
  )

  // Opening is the one moment the form starts over, however it was opened.
  // Untracked, so an edit landing while it is open leaves the form alone.
  $effect.pre(() => {
    if (open) {
      untrack(start)
    }
  })

  function start(): void {
    const doc = save.current!.document
    fields = takeOverDefaults(doc)
    confirmed = doc.save.save_type === 'journeyman'
    tenureEdited = false
    leftEdited = false
    problems = []
  }

  /** The tenure starts that day, and the old one ends it, unless edited. */
  function follow(date: string): void {
    fields.tenure_start = date
    if (!leftEdited) {
      fields.left_on = date
    }
  }

  function editSeasonStart(date: string): void {
    fields.season_start = date
    if (!tenureEdited) {
      follow(date)
    }
  }

  function editTenure(date: string): void {
    tenureEdited = true
    follow(date)
  }

  function editLeft(date: string): void {
    fields.left_on = date
    leftEdited = true
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    // Built over the save as it stands now, so a reload while the dialog was
    // open loses nothing.
    const built = takeOver($state.snapshot(save.current!.document) as SaveBundle, fields)
    if (!built.ok) {
      problems = built.problems
      return
    }
    const result = save.edit(built.edits)
    if (!result.ok) {
      problems =
        result.reason === 'invalid'
          ? result.rejections.map((r) => r.message)
          : ['Your save is reloading. Try again in a moment.']
      return
    }
    open = false
    if (fields.squad_start === 'import') {
      await goto(resolve('/(app)/import'))
      return
    }
    if (fields.formation === CUSTOM_FORMATION) {
      openGridOnArrival()
    }
    await goto(resolve('/(app)'))
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="overflow-visible sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>Take over a new club</Dialog.Title>
      <Dialog.Description>
        Your current clubs stay in the save, and you can still edit them.
      </Dialog.Description>
    </Dialog.Header>
    {#if !confirmed}
      <p class="text-sm">
        This save is single club. Taking over a new club makes it a journeyman save, with a club
        switcher in the header. You can change the save type back in save settings.
      </p>
      <Dialog.Footer>
        <Dialog.Close>
          {#snippet child({ props })}
            <Button variant="outline" {...props}>Cancel</Button>
          {/snippet}
        </Dialog.Close>
        <Button onclick={() => (confirmed = true)}>Make it journeyman</Button>
      </Dialog.Footer>
    {:else}
      <form class="grid gap-4" onsubmit={submit} novalidate>
        <Field.Group>
          <div class="grid gap-3 sm:grid-cols-2">
            <Field.Field>
              <Field.Label for="take-over-club">Club name</Field.Label>
              <Input
                id="take-over-club"
                required
                autocomplete="off"
                bind:value={fields.club_name}
              />
            </Field.Field>
            <Field.Field>
              <Field.Label for="take-over-league">League</Field.Label>
              <Input id="take-over-league" autocomplete="off" bind:value={fields.league_name} />
            </Field.Field>
          </div>
          <div class="grid gap-3 sm:grid-cols-[7rem_1fr_1fr]">
            <Field.Field>
              <Field.Label for="take-over-season">Season</Field.Label>
              <Input id="take-over-season" required bind:value={fields.season_label} />
            </Field.Field>
            <Field.Field>
              <Field.Label for="take-over-season-start">Starts</Field.Label>
              <DatePicker
                id="take-over-season-start"
                bind:value={() => fields.season_start, editSeasonStart}
              />
            </Field.Field>
            <Field.Field>
              <Field.Label for="take-over-season-end">Ends</Field.Label>
              <DatePicker id="take-over-season-end" bind:value={fields.season_end} />
            </Field.Field>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <Field.Field>
              <Field.Label for="take-over-tenure">Took charge</Field.Label>
              <DatePicker
                id="take-over-tenure"
                bind:value={() => fields.tenure_start, editTenure}
              />
            </Field.Field>
            {#if leavingNames !== ''}
              <Field.Field>
                <Field.Label for="take-over-left">{`Left ${leavingNames}`}</Field.Label>
                <DatePicker id="take-over-left" bind:value={() => fields.left_on, editLeft} />
              </Field.Field>
            {/if}
          </div>
          <SquadStartField
            prefix="take-over-"
            bind:squadStart={fields.squad_start}
            bind:formation={fields.formation}
          />
        </Field.Group>

        {#if problems.length > 0}
          <div class="text-sm text-destructive" role="alert">
            {#each problems as message, index (index)}
              <p>{message}</p>
            {/each}
          </div>
        {/if}

        <Dialog.Footer>
          <Dialog.Close>
            {#snippet child({ props })}
              <Button variant="outline" {...props}>Cancel</Button>
            {/snippet}
          </Dialog.Close>
          <Button type="submit">Take over</Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
