<!-- First-run setup (ADR 0009 §7): one form, one `createSave`, then the empty
     squad. Public: it renders whatever the shell's state. The season follows
     the game label, and the tenure the season start, until edited. -->
<script lang="ts">
  import { GAME_LABELS, SAVE_TYPES, type Rejection } from '@thoross/fm-squad-planner-shared'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { fillOptions } from '#lib/design-system/fill-options.ts'
  import {
    SAVE_TYPE_LABELS,
    buildNewSave,
    defaultFields,
    defaultSeason,
  } from '#lib/save/new-save.ts'

  const saveTypes = SAVE_TYPES.map((type) => ({ type, label: SAVE_TYPE_LABELS[type] }))
  const fields = $state(defaultFields())
  let seasonEdited = false
  let tenureEdited = false
  let problems: readonly string[] = $state([])
  let saving = $state(false)

  function pickGame(): void {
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

<main class="setup">
  <h1>Set up your save</h1>
  {#if activeSave.status === 'ready'}
    <p>This browser already holds a save.</p>
    <p><a href={resolve('/(app)')}>Open it</a></p>
  {:else}
    <form onsubmit={submit} novalidate>
      {#if problems.length > 0}
        <div role="alert">
          <p>Check these and try again:</p>
          <ul>
            {#each problems as problem, index (index)}
              <li>{problem}</li>
            {/each}
          </ul>
        </div>
      {/if}

      <label>
        Manager name
        <input name="manager_name" required autocomplete="off" bind:value={fields.manager_name} />
      </label>

      <fieldset>
        <legend>Save type</legend>
        <!-- The value is spread so the compiled radio has no branch that only
             its first render takes, as with fillOptions. -->
        {#each saveTypes as choice (choice.type)}
          <label>
            <input
              type="radio"
              name="save_type"
              {...{ value: choice.type }}
              bind:group={fields.save_type}
            />
            <span>{choice.label}</span>
          </label>
        {/each}
      </fieldset>

      <div class="field">
        <label for="game_label">Game</label>
        <select
          id="game_label"
          name="game_label"
          bind:value={fields.game_label}
          onchange={pickGame}
          {@attach fillOptions(GAME_LABELS)}
        ></select>
      </div>

      <label>
        Club name
        <input name="club_name" required autocomplete="off" bind:value={fields.club_name} />
      </label>

      <fieldset>
        <legend>First season</legend>
        <label>
          Season
          <input
            name="season_label"
            required
            bind:value={fields.season_label}
            oninput={() => (seasonEdited = true)}
          />
        </label>
        <label>
          Starts
          <input
            type="date"
            name="season_start"
            required
            bind:value={fields.season_start}
            oninput={editSeasonStart}
          />
        </label>
        <label>
          Ends
          <input
            type="date"
            name="season_end"
            required
            bind:value={fields.season_end}
            oninput={() => (seasonEdited = true)}
          />
        </label>
      </fieldset>

      <label>
        Took charge
        <input
          type="date"
          name="tenure_start"
          required
          bind:value={fields.tenure_start}
          oninput={() => (tenureEdited = true)}
        />
      </label>

      <button type="submit" disabled={saving}>Start planning</button>
    </form>
  {/if}
</main>

<style>
  .setup {
    max-width: 32rem;
    margin: var(--space-6) auto;
    padding: 0 var(--space-4);
  }
  h1 {
    font-size: var(--text-xl);
    margin-bottom: var(--space-4);
  }
  form,
  fieldset {
    display: grid;
    gap: var(--space-3);
  }
  fieldset {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: var(--space-3);
  }
  label,
  .field {
    display: grid;
    gap: var(--space-1);
  }
  label:has(> input[type='radio']) {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  input:not([type='radio']),
  select {
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text);
  }
  [role='alert'] {
    color: var(--error);
  }
  [role='alert'] ul {
    list-style: disc;
    padding-left: var(--space-5);
  }
  button[type='submit'] {
    justify-self: start;
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-sm);
    background: var(--chrome-bg);
    color: var(--chrome-text);
  }
</style>
