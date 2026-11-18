<!-- First-run setup (ADR 0009 §7, amended by ADR 0019 §6): one form, one
     `createSave`. It asks how the squad will start: *Import from FM* creates no
     formation and goes to `/import`; *Build it by hand* writes the picked
     preset with the save and lands on the depth chart, where *Custom…* opens
     the grid dialog. Public: it renders whatever the shell's state. The season follows
     the game label, and the tenure the season start, until edited. The look is
     the sectioned card picked from the prototype/save-setup branch, built from
     the shadcn-svelte primitives (ADR 0027): one card under a navy masthead,
     in numbered sections, with the save type as choice cards. A JSON save
     can be imported instead (ADR 0017), above the form. -->
<script lang="ts">
  import { GAME_LABELS, type GameLabel, type Rejection } from '@thoross/fm-squad-planner-shared'
  import RightArrowIcon from '@lucide/svelte/icons/arrow-right'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import * as Alert from '#lib/components/ui/alert/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as Card from '#lib/components/ui/card/index.ts'
  import * as Field from '#lib/components/ui/field/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import DatePicker from '#lib/design-system/DatePicker.svelte'
  import ImportSave from '#lib/save/ImportSave.svelte'
  import ReplaceSaveDialog from '#lib/save/ReplaceSaveDialog.svelte'
  import Select from '#lib/design-system/Select.svelte'
  import { openGridOnArrival } from '#lib/shell/arrival.ts'
  import * as RadioGroup from '#lib/components/ui/radio-group/index.ts'
  import { Spinner } from '#lib/components/ui/spinner/index.ts'
  import * as ToggleGroup from '#lib/components/ui/toggle-group/index.ts'
  import {
    CUSTOM_FORMATION,
    FORMATION_OPTIONS,
    SAVE_TYPE_CHOICES,
    SQUAD_START_CHOICES,
    buildNewSave,
    defaultFields,
    defaultSeason,
  } from '#lib/save/new-save.ts'

  const fields = $state(defaultFields())
  let seasonEdited = false
  let tenureEdited = false
  let problems: readonly string[] = $state([])
  let saving = $state(false)
  // Local mode keeps one save (ADR 0009 §10): with one held, the form shows
  // only once the replace is confirmed, and creating replaces it.
  let confirming = $state(false)
  let replaceConfirmed = $state(false)

  // The save this browser already holds, named as the header names it.
  const held = $derived(
    [activeSave.activeClub?.name, activeSave.activeSeason?.label]
      .filter((part) => part !== undefined)
      .join(' · '),
  )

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
    if (!tenureEdited) {
      fields.tenure_start = fields.season_start
    }
  }

  function editSeasonEnd(date: string): void {
    fields.season_end = date
    seasonEdited = true
  }

  function editTenure(date: string): void {
    fields.tenure_start = date
    tenureEdited = true
  }

  const messages = (rejections: readonly Rejection[]) => rejections.map((r) => r.message)

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const built = buildNewSave(fields)
    if (!built.ok) {
      problems = messages(built.rejections)
      return
    }
    saving = true
    const created = replaceConfirmed
      ? await activeSave.replaceSave(built.value)
      : await activeSave.createSave(built.value)
    saving = false
    if (created.ok) {
      if (fields.squad_start === 'import') {
        await goto(resolve('/(app)/import'))
        return
      }
      if (fields.formation === CUSTOM_FORMATION) {
        openGridOnArrival()
      }
      await goto(resolve('/(app)'))
      return
    }
    problems =
      created.reason === 'invalid'
        ? messages(created.rejections)
        : ["Your save couldn't be created. Try again."]
  }
</script>

<div class="min-h-screen bg-(--canvas)">
  <header class="bg-(--chrome-bg) px-6 pt-3 pb-12 text-xl">
    <span class="font-heading font-bold">FM Squad Planner</span>
  </header>

  <Card.Root class="mx-auto -mt-8 mb-12 max-w-xl">
    <Card.Header>
      <Card.Title><h1 class="text-2xl font-bold">Set up your save</h1></Card.Title>
      <Card.Description>Name your manager, your club and your first season.</Card.Description>
    </Card.Header>

    {#if activeSave.status === 'ready' && !replaceConfirmed}
      <Card.Content>
        <p class="pb-3 text-sm text-muted-foreground">Load an existing save</p>
        <Alert.Root>
          <Alert.Description>
            <div class="flex items-center justify-between gap-3">
              <p class="mb-0! self-center p-0 font-heading text-lg font-semibold">{held}</p>
              <Button href={resolve('/(app)')}>Open it <RightArrowIcon /></Button>
            </div>
          </Alert.Description>
        </Alert.Root>
        <Button variant="link" class="mt-2 px-0" onclick={() => (confirming = true)}>
          Start a new save instead
        </Button>
      </Card.Content>
      <ReplaceSaveDialog
        save={activeSave}
        bind:open={confirming}
        action="Start a new save"
        onconfirm={() => {
          replaceConfirmed = true
          return Promise.resolve(null)
        }}
      />
    {:else}
      <Card.Content>
        <Field.Group>
          {#if activeSave.replaceFailed !== null}
            <Alert.Root variant="destructive">
              <Alert.Title>Your old save was deleted, but the new one wasn’t stored.</Alert.Title>
              <Alert.Description>
                {`${activeSave.replaceFailed === 'full' ? 'This browser’s storage is full.' : 'Storing it failed.'} If you were importing a file, the file is unchanged. Import it again, or set up a save below.`}
              </Alert.Description>
            </Alert.Root>
          {/if}
          <ImportSave confirmed={replaceConfirmed} />
        </Field.Group>
      </Card.Content>
      <form onsubmit={submit} novalidate class="contents">
        <Card.Content>
          <Field.Group>
            {#if problems.length > 0}
              <Alert.Root variant="destructive">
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

            <Field.Set>
              <Field.Legend class="section"><span class="num">1</span> You</Field.Legend>
              <Field.Group>
                <Field.Field>
                  <Field.Label for="manager_name">Manager name</Field.Label>
                  <Input
                    id="manager_name"
                    name="manager_name"
                    required
                    autocomplete="off"
                    bind:value={fields.manager_name}
                  />
                </Field.Field>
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
                          <Field.Content>
                            <Field.Title {...{ id: `save-type-${choice.key}-label` }}>
                              {choice.label}
                            </Field.Title>
                            <Field.Description {...{ id: `save-type-${choice.key}-hint` }}>
                              {choice.hint}
                            </Field.Description>
                          </Field.Content>
                          <RadioGroup.Item
                            {...{
                              value: choice.key,
                              id: `save-type-${choice.key}`,
                              'aria-labelledby': `save-type-${choice.key}-label`,
                              'aria-describedby': `save-type-${choice.key}-hint`,
                            }}
                          />
                        </Field.Field>
                      </Field.Label>
                    {/each}
                  </RadioGroup.Root>
                </Field.Set>
              </Field.Group>
            </Field.Set>

            <Field.Set>
              <Field.Legend class="section"><span class="num">2</span> Club</Field.Legend>
              <div class="flex flex-wrap items-end gap-3">
                <Field.Field class="min-w-56 flex-1">
                  <Field.Label for="club_name">Club name</Field.Label>
                  <Input
                    id="club_name"
                    name="club_name"
                    required
                    autocomplete="off"
                    bind:value={fields.club_name}
                  />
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
            </Field.Set>

            <Field.Set>
              <Field.Legend class="section"><span class="num">3</span> First season</Field.Legend>
              <Field.Group>
                <div class="grid gap-3 sm:grid-cols-[7rem_1fr_1fr]">
                  <Field.Field>
                    <Field.Label for="season_label">Season</Field.Label>
                    <Input
                      id="season_label"
                      name="season_label"
                      required
                      bind:value={fields.season_label}
                      oninput={() => (seasonEdited = true)}
                    />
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
                      bind:value={() => fields.season_end, editSeasonEnd}
                    />
                  </Field.Field>
                </div>
                <Field.Field class="sm:max-w-56">
                  <Field.Label for="tenure_start">Took charge</Field.Label>
                  <DatePicker
                    id="tenure_start"
                    aria-describedby="tenure-hint"
                    bind:value={() => fields.tenure_start, editTenure}
                  />
                  <Field.Description id="tenure-hint">
                    Defaults to the season start. Change it if you joined mid-season.
                  </Field.Description>
                </Field.Field>
              </Field.Group>
            </Field.Set>

            <Field.Set>
              <Field.Legend class="section"><span class="num">4</span> Squad</Field.Legend>
              <Field.Group>
                <Field.Set>
                  <Field.Legend variant="label">How will you start the squad?</Field.Legend>
                  <RadioGroup.Root
                    name="squad_start"
                    bind:value={fields.squad_start}
                    class="grid gap-2 sm:grid-cols-2"
                  >
                    {#each SQUAD_START_CHOICES as choice (choice.key)}
                      <Field.Label {...{ for: `squad-start-${choice.key}` }}>
                        <Field.Field orientation="horizontal">
                          <Field.Content>
                            <Field.Title {...{ id: `squad-start-${choice.key}-label` }}>
                              {choice.label}
                            </Field.Title>
                            <Field.Description {...{ id: `squad-start-${choice.key}-hint` }}>
                              {choice.hint}
                            </Field.Description>
                          </Field.Content>
                          <RadioGroup.Item
                            {...{
                              value: choice.key,
                              id: `squad-start-${choice.key}`,
                              'aria-labelledby': `squad-start-${choice.key}-label`,
                              'aria-describedby': `squad-start-${choice.key}-hint`,
                            }}
                          />
                        </Field.Field>
                      </Field.Label>
                    {/each}
                  </RadioGroup.Root>
                </Field.Set>
                {#if fields.squad_start === 'by_hand'}
                  <Field.Field class="sm:max-w-64">
                    <Select
                      id="formation"
                      label="Formation"
                      options={FORMATION_OPTIONS}
                      required
                      bind:value={() => fields.formation, (key) => (fields.formation = key!)}
                    />
                  </Field.Field>
                {/if}
              </Field.Group>
            </Field.Set>
          </Field.Group>
        </Card.Content>

        <Card.Footer class="flex-wrap gap-3">
          <Button type="submit" disabled={saving} class="h-8 w-full font-[--font-heading] text-lg">
            {#if saving}
              <Spinner data-icon="inline-start" aria-hidden="true" />
              Creating…
            {:else}
              Start planning
            {/if}
          </Button>
          <span class="text-sm text-muted-foreground">
            No account needed. Your save stays in this browser.
          </span>
        </Card.Footer>
      </form>
    {/if}
  </Card.Root>
</div>

<style>
  /* The numbered section headings: the one look the primitives don't have. */
  :global([data-slot='field-legend'].section) {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--accent);
    font-family: var(--font-heading);
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .num {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--bg);
    font-size: var(--text-2xs);
  }
</style>
