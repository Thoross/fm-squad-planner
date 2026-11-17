<!-- First-run setup (ADR 0009 §7): one form, one `createSave`, then the empty
     squad. Public: it renders whatever the shell's state. The season follows
     the game label, and the tenure the season start, until edited. The look is
     the sectioned card picked from the prototype/save-setup branch: one card
     under a navy masthead, in numbered sections, with the save type as tiles
     that explain themselves. -->
<script lang="ts">
  import {
    GAME_LABELS,
    SAVE_TYPES,
    type GameLabel,
    type Rejection,
  } from '@thoross/fm-squad-planner-shared'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import {
    SAVE_TYPE_HINTS,
    SAVE_TYPE_LABELS,
    buildNewSave,
    defaultFields,
    defaultSeason,
  } from '#lib/save/new-save.ts'

  const saveTypes = SAVE_TYPES.map((type) => ({
    type,
    label: SAVE_TYPE_LABELS[type],
    hint: SAVE_TYPE_HINTS[type],
  }))
  const fields = $state(defaultFields())
  let seasonEdited = false
  let tenureEdited = false
  let problems: readonly string[] = $state([])
  let saving = $state(false)

  // The save this browser already holds, named as the header names it.
  const held = $derived(
    [activeSave.activeClub?.name, activeSave.activeSeason?.label]
      .filter((part) => part !== undefined)
      .join(' · '),
  )

  function pickGame(game: GameLabel): void {
    fields.game_label = game
    if (!seasonEdited) {
      Object.assign(fields, defaultSeason(fields.game_label))
    }
    if (!tenureEdited) {
      fields.tenure_start = fields.season_start
    }
  }

  function editSeasonStart(): void {
    seasonEdited = true
    if (!tenureEdited) {
      fields.tenure_start = fields.season_start
    }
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
    const created = await activeSave.createSave(built.value)
    saving = false
    if (created.ok) {
      await goto(resolve('/(app)/squad'))
      return
    }
    problems =
      created.reason === 'invalid'
        ? messages(created.rejections)
        : ["Your save couldn't be created. Try again."]
  }
</script>

<div class="page">
  <header class="masthead">
    <span class="brand">FM Squad Planner</span>
  </header>

  <main class="card">
    <div class="intro">
      <h1>Set up your save</h1>
      <p>Name your manager, your club and your first season.</p>
    </div>

    {#if activeSave.status === 'ready'}
      <div class="notice">
        <div>
          <p>This browser already holds a save.</p>
          <p class="held">{held}</p>
        </div>
        <p><a href={resolve('/(app)')}>Open it</a></p>
      </div>
    {:else}
      <form onsubmit={submit} novalidate>
        {#if problems.length > 0}
          <div class="problems" role="alert">
            <p>Check these and try again:</p>
            <ul>
              {#each problems as problem, index (index)}
                <li>{problem}</li>
              {/each}
            </ul>
          </div>
        {/if}

        <section aria-labelledby="section-you">
          <h2 id="section-you"><span class="num" aria-hidden="true">1</span> You</h2>
          <label class="field">
            <span>Manager name</span>
            <input
              name="manager_name"
              required
              autocomplete="off"
              bind:value={fields.manager_name}
            />
          </label>
          <fieldset class="field">
            <legend>Save type</legend>
            <div class="tiles">
              <!-- Per-choice attributes are spread so the compiled markup has
                   no branch that only its first render takes. -->
              {#each saveTypes as choice (choice.type)}
                <label class="tile">
                  <input
                    type="radio"
                    name="save_type"
                    {...{
                      value: choice.type,
                      'aria-labelledby': `save-type-${choice.type}`,
                      'aria-describedby': `save-type-${choice.type}-hint`,
                    }}
                    bind:group={fields.save_type}
                  />
                  <strong {...{ id: `save-type-${choice.type}` }}>{choice.label}</strong>
                  <span {...{ id: `save-type-${choice.type}-hint` }} class="hint"
                    >{choice.hint}</span
                  >
                </label>
              {/each}
            </div>
          </fieldset>
        </section>

        <section aria-labelledby="section-club">
          <h2 id="section-club"><span class="num" aria-hidden="true">2</span> Club</h2>
          <div class="row">
            <label class="field grow">
              <span>Club name</span>
              <input name="club_name" required autocomplete="off" bind:value={fields.club_name} />
            </label>
            <fieldset class="field">
              <legend>Game</legend>
              <div class="segmented">
                <!-- Not bind:group: picking a game also moves the season and
                     the tenure until they are edited, so the change goes
                     through pickGame. -->
                {#each GAME_LABELS as game (game)}
                  <label>
                    <input
                      type="radio"
                      name="game_label"
                      {...{ value: game }}
                      checked={fields.game_label === game}
                      onchange={() => pickGame(game)}
                    />
                    <span>{game}</span>
                  </label>
                {/each}
              </div>
            </fieldset>
          </div>
        </section>

        <section aria-labelledby="section-season">
          <h2 id="section-season"><span class="num" aria-hidden="true">3</span> First season</h2>
          <div class="row">
            <label class="field narrow">
              <span>Season</span>
              <input
                name="season_label"
                required
                bind:value={fields.season_label}
                oninput={() => (seasonEdited = true)}
              />
            </label>
            <label class="field">
              <span>Starts</span>
              <input
                type="date"
                name="season_start"
                required
                bind:value={fields.season_start}
                oninput={editSeasonStart}
              />
            </label>
            <label class="field">
              <span>Ends</span>
              <input
                type="date"
                name="season_end"
                required
                bind:value={fields.season_end}
                oninput={() => (seasonEdited = true)}
              />
            </label>
          </div>
          <div class="field">
            <label for="tenure_start">Took charge</label>
            <input
              type="date"
              id="tenure_start"
              name="tenure_start"
              class="date"
              required
              aria-describedby="tenure-hint"
              bind:value={fields.tenure_start}
              oninput={() => (tenureEdited = true)}
            />
            <small id="tenure-hint" class="hint">
              Defaults to the season start. Change it if you joined mid-season.
            </small>
          </div>
        </section>

        <footer>
          <button type="submit" disabled={saving}>{saving ? 'Creating…' : 'Start planning'}</button>
          <span class="hint">No account needed. Your save stays in this browser.</span>
        </footer>
      </form>
    {/if}
  </main>
</div>

<style>
  .page {
    min-height: 100vh;
    background: var(--canvas);
  }
  .masthead {
    padding: var(--space-3) var(--space-5) var(--space-7);
    background: var(--chrome-bg);
    color: var(--chrome-text);
  }
  .brand {
    font-family: var(--font-heading);
    font-weight: 700;
  }
  .card {
    max-width: 36rem;
    margin: calc(-1 * var(--space-6)) auto var(--space-7);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--raised);
    box-shadow: var(--shadow-raised);
  }
  .intro {
    padding: var(--space-5) var(--space-5) var(--space-3);
  }
  h1 {
    font-size: var(--text-2xl);
    font-weight: 700;
  }
  .intro p,
  .hint {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .notice {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
    margin: 0 var(--space-5) var(--space-5);
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--selected);
  }
  .held {
    font-weight: 600;
  }
  .problems {
    margin: 0 var(--space-5) var(--space-3);
    padding: var(--space-3);
    border: 1px solid var(--error);
    border-left-width: 4px;
    border-radius: var(--radius-sm);
    color: var(--error);
    font-size: var(--text-sm);
  }
  .problems ul {
    list-style: disc;
    padding-left: var(--space-5);
  }
  section {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-top: 1px solid var(--border);
  }
  h2 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--accent);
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
  .field {
    display: grid;
    gap: var(--space-1);
    align-content: start;
  }
  .field > span,
  .field > label,
  legend {
    font-size: var(--text-sm);
    font-weight: 600;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: var(--space-1);
    padding: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .grow {
    flex: 1 1 14rem;
  }
  .narrow {
    flex: 0 0 7rem;
  }
  input:not([type='radio']) {
    width: 100%;
    min-height: 32px;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text);
  }
  input[type='date'] {
    font-family: var(--font-mono);
  }
  input.date {
    width: auto;
    justify-self: start;
  }
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .tile {
    position: relative;
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .tile:has(input:checked) {
    border-color: var(--text);
    background: var(--selected);
    box-shadow: inset 0 0 0 1px var(--text);
  }
  /* One focus ring for every control, native or custom. */
  input:not([type='radio']):focus-visible,
  button:focus-visible,
  .tile:has(input:focus-visible),
  .segmented label:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .tile input,
  .segmented input {
    position: absolute;
    opacity: 0;
  }
  .segmented {
    display: inline-flex;
    height: 32px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .segmented label {
    position: relative;
    display: grid;
    place-items: center;
    padding: 0 var(--space-3);
    font-family: var(--font-mono);
    cursor: pointer;
  }
  .segmented label + label {
    border-left: 1px solid var(--border-strong);
  }
  .segmented label:has(input:checked) {
    background: var(--text);
    color: var(--bg);
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-top: 1px solid var(--border);
    border-radius: 0 0 var(--radius-md) var(--radius-md);
    background: var(--canvas);
  }
  button[type='submit'] {
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-sm);
    background: var(--chrome-bg);
    color: var(--chrome-text);
    font-weight: 600;
  }
  @media (max-width: 480px) {
    .tiles {
      grid-template-columns: 1fr;
    }
    .masthead,
    .intro,
    section,
    footer {
      padding-inline: var(--space-4);
    }
  }
</style>
