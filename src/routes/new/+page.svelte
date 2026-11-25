<!-- First-run setup (ADR 0009 §7, amended by ADR 0019 §6): one form, one
     `createSave`. It asks how the squad will start: *Import from FM* creates no
     formation and goes to `/import`; *Build it by hand* writes the picked
     preset with the save and lands on the depth chart, where *Custom…* opens
     the grid dialog. Public: it renders whatever the shell's state. The season follows
     the game label, and the tenure the season start, until edited. The look is
     the Screens canvas's *New save* page: one card of settings sections under
     the navy band, one primary action. Restoring a JSON save (ADR 0017) is the
     other way in, so it sits beside the heading. A save already in this
     browser is named above, and Start planning confirms its replace (§10). -->
<script lang="ts">
  import {
    GAME_LABELS,
    type GameLabel,
    type Rejection,
    type SaveBundle,
  } from '@thoross/fm-squad-planner-shared'
  import { tick } from 'svelte'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { DatePicker, SettingsSection, ThemeSwitch } from '@thoross/fm-squad-planner-design-system'
  import { downloadFile } from '#lib/save/download.ts'
  import ImportSave from '#lib/save/ImportSave.svelte'
  import ReplaceSaveDialog from '#lib/save/ReplaceSaveDialog.svelte'
  import { openGridOnArrival } from '#lib/shell/arrival.ts'
  import * as RadioGroup from '@thoross/fm-squad-planner-design-system/ui/radio-group'
  import { Spinner } from '@thoross/fm-squad-planner-design-system/ui/spinner'
  import * as ToggleGroup from '@thoross/fm-squad-planner-design-system/ui/toggle-group'
  import SquadStartField from '#lib/save/SquadStartField.svelte'
  import {
    CUSTOM_FORMATION,
    SAVE_TYPE_CHOICES,
    buildNewSave,
    defaultFields,
    defaultSeason,
  } from '#lib/save/new-save.ts'

  // The fields the shared checks can refuse, by the path they name, in the
  // form's order so the first refused takes focus, each in the form's words.
  // The date pickers only ever hold a date, so only the end's order is checked.
  type Checked = 'manager_name' | 'club_name' | 'season_label' | 'season_end'
  const FIELD_AT: Record<string, Checked> = {
    'save.manager_name': 'manager_name',
    'clubs.0.name': 'club_name',
    'seasons.0.label': 'season_label',
    'seasons.0.end_date': 'season_end',
  }
  const WORDS: Record<Checked, string> = {
    manager_name: 'A save needs a manager name.',
    club_name: 'A save needs a club name.',
    season_label: 'A season needs a name.',
    season_end: 'A season ends after it starts.',
  }

  const fields = $state(defaultFields())
  let seasonEdited = false
  let tenureEdited = false
  /** Each field's refusal, shown under it. */
  let fieldErrors: Partial<Record<Checked, string>> = $state({})
  /** The checked save, waiting on the replace confirm. */
  let pending: SaveBundle | null = null
  /** Refusals no field owns, such as the store's. */
  let problems: readonly string[] = $state([])
  let restoreProblems: readonly string[] = $state([])
  let saving = $state(false)
  // Local mode keeps one save (ADR 0009 §10): with one held, Start planning
  // asks before replacing it.
  let confirming = $state(false)

  const holding = $derived(activeSave.status === 'ready' && activeSave.current !== null)
  // The save this browser already holds, named as the header names it.
  const held = $derived(
    [activeSave.activeClub?.name, activeSave.activeSeason?.label]
      .filter((part) => part !== undefined)
      .join(' · '),
  )

  async function refuse(rejections: readonly Rejection[]): Promise<void> {
    const errors: Partial<Record<Checked, string>> = {}
    const rest: string[] = []
    for (const r of rejections) {
      const name = FIELD_AT[r.path.join('.')]
      if (name === undefined) {
        rest.push(r.message)
      } else {
        errors[name] = WORDS[name]
      }
    }
    fieldErrors = errors
    problems = rest
    const first = Object.values(FIELD_AT).find((name) => errors[name] !== undefined)
    if (first !== undefined) {
      await tick()
      document.getElementById(first)?.focus()
    }
  }

  function clear(name: Checked): void {
    if (fieldErrors[name] !== undefined) {
      fieldErrors = { ...fieldErrors, [name]: undefined }
    }
  }

  // A single toggle group lets its pressed item be pressed off, which
  // leaves no game: ignore that.
  function pickGame(game: string): void {
    if (!isGame(game)) {
      return
    }
    fields.game_label = game
    if (!seasonEdited) {
      Object.assign(fields, defaultSeason(fields.game_label))
    }
    if (!tenureEdited) {
      fields.tenure_start = fields.season_start
    }
  }

  const isGame = (value: string): value is GameLabel =>
    (GAME_LABELS as readonly string[]).includes(value)

  function editSeasonStart(date: string): void {
    fields.season_start = date
    seasonEdited = true
    clear('season_end')
    if (!tenureEdited) {
      fields.tenure_start = fields.season_start
    }
  }

  function editSeasonEnd(date: string): void {
    fields.season_end = date
    seasonEdited = true
    clear('season_end')
  }

  function editTenure(date: string): void {
    fields.tenure_start = date
    tenureEdited = true
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const built = buildNewSave(fields)
    if (!built.ok) {
      await refuse(built.rejections)
      return
    }
    fieldErrors = {}
    problems = []
    pending = built.value
    if (holding) {
      confirming = true
      return
    }
    await create()
  }

  /** Create the save, replacing a held one: `null` when done, or why not. */
  async function create(): Promise<string | null> {
    saving = true
    const created = holding
      ? await activeSave.replaceSave(pending!)
      : await activeSave.createSave(pending!)
    saving = false
    if (created.ok) {
      if (fields.squad_start === 'import') {
        await goto(resolve('/(app)/import'))
        return null
      }
      if (fields.formation === CUSTOM_FORMATION) {
        openGridOnArrival()
      }
      await goto(resolve('/(app)'))
      return null
    }
    if (created.reason === 'invalid') {
      await refuse(created.rejections)
      return null
    }
    if (activeSave.replaceFailed !== null) {
      // The old save went with the delete: the alert above explains.
      return null
    }
    const why = "Your save couldn't be created. Try again."
    problems = [why]
    return why
  }

  const describedBy = (name: Checked) => (fieldErrors[name] ? `${name}-error` : undefined)
</script>

<svelte:head>
  <title>Set up your save · FM Squad Planner</title>
</svelte:head>

<div class="flex min-h-screen flex-col bg-(--bg) text-(--text)">
  <!-- The band is navy in both themes, so its controls draw as dark. -->
  <header data-theme="dark" class="bg-(--chrome-bg) text-(--chrome-text)">
    <div class="mx-auto flex min-h-12 max-w-300 items-center gap-4 px-4">
      <span class="text-base font-semibold">FM Squad Planner</span>
      <span class="grow"></span>
      <ThemeSwitch />
    </div>
  </header>

  <main class="mx-auto flex w-full max-w-220 flex-col gap-5 px-4 pt-6 pb-10">
    {#if holding}
      <Alert.Root>
        <Alert.Title>{`This browser already has a save: ${held}`}</Alert.Title>
        <Alert.Description>
          <span class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>
              Starting a new save, or restoring a file, replaces it. Export it first to keep a copy
              you can restore.
            </span>
            <Button variant="outline" size="sm" onclick={() => downloadFile(activeSave.toFile())}>
              Export it first
            </Button>
          </span>
        </Alert.Description>
      </Alert.Root>
    {/if}

    {#if activeSave.replaceFailed !== null}
      <Alert.Root variant="destructive">
        <Alert.Title>Your old save was deleted, but the new one wasn’t stored.</Alert.Title>
        <Alert.Description>
          {`${activeSave.replaceFailed === 'full' ? 'This browser’s storage is full.' : 'Storing it failed.'} If you were importing a file, the file is unchanged. Import it again, or set up a save below.`}
        </Alert.Description>
      </Alert.Root>
    {/if}

    {#if restoreProblems.length > 0}
      <Alert.Root variant="destructive">
        <Alert.Title>This file can’t be restored</Alert.Title>
        <Alert.Description>
          <p>{`${restoreProblems.join(' ')} Nothing changed.`}</p>
        </Alert.Description>
      </Alert.Root>
    {/if}

    <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div class="flex min-w-0 flex-[1_1_360px] flex-col gap-1">
        <h1 class="font-heading text-[32px]/[38px] font-semibold">Set up your save</h1>
        <p class="text-muted-foreground">Name your manager, your club and your first season.</p>
      </div>
      <ImportSave restore bind:problems={restoreProblems} />
    </div>

    <!-- Visible overflow: the Formation list opens inside the card and would be clipped. -->
    <Card.Root class="overflow-visible">
      <form onsubmit={submit} novalidate>
        <Card.Content>
          {#if problems.length > 0}
            <Alert.Root variant="destructive" class="mb-4">
              <Alert.Title>Check these and try again:</Alert.Title>
              <Alert.Description>
                <ul class="list-disc pl-5">
                  {#each problems as problem, index (index)}
                    <li>{problem}</li>
                  {/each}
                </ul>
              </Alert.Description>
            </Alert.Root>
          {/if}

          <SettingsSection
            id="you"
            title="You"
            description="You can change the save type later in save settings."
          >
            <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Field.Field>
                <Field.Label for="manager_name">Manager name</Field.Label>
                <Input
                  id="manager_name"
                  name="manager_name"
                  required
                  autocomplete="off"
                  aria-invalid={fieldErrors.manager_name !== undefined || undefined}
                  aria-describedby={describedBy('manager_name')}
                  bind:value={fields.manager_name}
                  oninput={() => clear('manager_name')}
                />
                {#if fieldErrors.manager_name}
                  <Field.Error id="manager_name-error">{fieldErrors.manager_name}</Field.Error>
                {/if}
              </Field.Field>
              <Field.Set class="w-auto">
                <Field.Legend variant="label">Game</Field.Legend>
                <!-- Bound through pickGame: picking a game also moves the
                     season and the tenure until they are edited. -->
                <ToggleGroup.Root
                  type="single"
                  variant="outline"
                  bind:value={() => fields.game_label, pickGame}
                  aria-label="Game"
                >
                  {#each GAME_LABELS as game (game)}
                    <ToggleGroup.Item {...{ value: game }} class="font-mono">
                      {game}
                    </ToggleGroup.Item>
                  {/each}
                </ToggleGroup.Root>
              </Field.Set>
            </div>
            <Field.Set>
              <Field.Legend variant="label">Save type</Field.Legend>
              <RadioGroup.Root
                name="save_type"
                bind:value={fields.save_type}
                class="grid gap-2 sm:grid-cols-2"
              >
                <!-- Per-choice attributes are spread so the compiled markup
                     has no branch that only its first render takes. -->
                {#each SAVE_TYPE_CHOICES as choice (choice.key)}
                  <Field.Label {...{ for: `save-type-${choice.key}` }}>
                    <Field.Field orientation="horizontal">
                      <RadioGroup.Item
                        {...{
                          value: choice.key,
                          id: `save-type-${choice.key}`,
                          'aria-labelledby': `save-type-${choice.key}-label`,
                          'aria-describedby': `save-type-${choice.key}-hint`,
                        }}
                      />
                      <Field.Content>
                        <Field.Title {...{ id: `save-type-${choice.key}-label` }}>
                          {choice.label}
                        </Field.Title>
                        <Field.Description {...{ id: `save-type-${choice.key}-hint` }}>
                          {choice.hint}
                        </Field.Description>
                      </Field.Content>
                    </Field.Field>
                  </Field.Label>
                {/each}
              </RadioGroup.Root>
            </Field.Set>
          </SettingsSection>

          <SettingsSection id="club" title="Your club" description="As FM spells it.">
            <Field.Field>
              <Field.Label for="club_name">Club name</Field.Label>
              <Input
                id="club_name"
                name="club_name"
                required
                autocomplete="off"
                aria-invalid={fieldErrors.club_name !== undefined || undefined}
                aria-describedby={describedBy('club_name')}
                bind:value={fields.club_name}
                oninput={() => clear('club_name')}
              />
              {#if fieldErrors.club_name}
                <Field.Error id="club_name-error">{fieldErrors.club_name}</Field.Error>
              {/if}
            </Field.Field>
          </SettingsSection>

          <SettingsSection
            id="season"
            title="First season"
            description="Your league's dates. Contracts are judged against them."
          >
            <Field.Group class="gap-3">
              <div class="grid grid-cols-2 gap-4 sm:grid-cols-[7.5rem_repeat(3,minmax(0,1fr))]">
                <Field.Field>
                  <Field.Label for="season_label">Season</Field.Label>
                  <Input
                    id="season_label"
                    name="season_label"
                    required
                    aria-invalid={fieldErrors.season_label !== undefined || undefined}
                    aria-describedby={describedBy('season_label')}
                    bind:value={fields.season_label}
                    oninput={() => {
                      seasonEdited = true
                      clear('season_label')
                    }}
                  />
                  {#if fieldErrors.season_label}
                    <Field.Error id="season_label-error">{fieldErrors.season_label}</Field.Error>
                  {/if}
                </Field.Field>
                <Field.Field>
                  <Field.Label for="season_start">Starts</Field.Label>
                  <DatePicker
                    id="season_start"
                    bind:value={() => fields.season_start, editSeasonStart}
                  />
                </Field.Field>
                <Field.Field>
                  <Field.Label for="season_end">Ends</Field.Label>
                  <DatePicker
                    id="season_end"
                    aria-invalid={fieldErrors.season_end !== undefined || undefined}
                    aria-describedby={describedBy('season_end')}
                    bind:value={() => fields.season_end, editSeasonEnd}
                  />
                  {#if fieldErrors.season_end}
                    <Field.Error id="season_end-error">{fieldErrors.season_end}</Field.Error>
                  {/if}
                </Field.Field>
                <Field.Field>
                  <Field.Label for="tenure_start">Took charge</Field.Label>
                  <DatePicker
                    id="tenure_start"
                    aria-describedby="tenure-hint"
                    bind:value={() => fields.tenure_start, editTenure}
                  />
                </Field.Field>
              </div>
              <Field.Description id="tenure-hint">
                Took charge follows Starts until you change it. Change it if you joined mid-season.
              </Field.Description>
            </Field.Group>
          </SettingsSection>

          <SettingsSection
            id="squad"
            title="Squad"
            description="Either way, you can import or add players later."
          >
            <SquadStartField
              bind:squadStart={fields.squad_start}
              bind:formation={fields.formation}
            />
          </SettingsSection>

          <div
            class="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <span class="text-xs text-muted-foreground">
              {holding
                ? 'No account needed. This browser holds one save.'
                : 'No account needed. Your save stays in this browser.'}
            </span>
            <Button type="submit" disabled={saving}>
              {#if saving}
                <Spinner data-icon="inline-start" aria-hidden="true" />
                Creating…
              {:else}
                Start planning
              {/if}
            </Button>
          </div>
        </Card.Content>
      </form>
    </Card.Root>
  </main>
</div>

<ReplaceSaveDialog
  save={activeSave}
  bind:open={confirming}
  action="Replace save"
  onconfirm={create}
/>
