<!-- The import review (ADR 0016 §§1, 3, 5, 9): every row of the file in file
     order beside a detail pane for the active one. It holds the only state the
     import has, the parsed file (a prop) and one decision per row, and derives
     the proposal from them and the active save (ADR 0014 §2), so a reload
     recomputes it and the decisions survive. The list is one Tab stop, like
     the depth chart and the positions grid. Commit waits on one batch and
     locks the review meanwhile (ADR 0014 §8). A conflict reloads the save, and
     every row the reload changed is marked ↻ and blocks Import until it is
     checked (ADR 0016 §6). -->
<script lang="ts">
  import { tick } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import type { Rejection } from '@thoross/fm-squad-planner-shared'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import type { ActiveSave, ImportOutcome } from '#lib/save/active-save.svelte.ts'
  import type { PlayerWithPositions } from '#lib/players/squad.ts'
  import {
    blockingText,
    buildCommit,
    canCommit,
    countsOf,
    importNotice,
    refusedRows,
    type Commit,
  } from './batch.ts'
  import Comparison from './Comparison.svelte'
  import {
    comparisonOf,
    importsAsOf,
    targetKey,
    targetOf,
    targetOptions,
    type Answer,
  } from './comparison.ts'
  import ImportsAs from './ImportsAs.svelte'
  import RowFields from './RowFields.svelte'
  import { paneFieldOf, rowFieldsOf } from './row-fields.ts'
  import { changedElsewhere, reloadBanner, reloadMarks, rowSummary } from './reload.ts'
  import {
    XI_DEFAULTS,
    XI_INCOMPLETE,
    outOfPosition,
    startingXiOf,
    xiNotice,
    type XiChoices,
  } from './starting-xi.ts'
  import type { ParsedFile } from './decode.ts'
  import {
    FIELD_LABELS,
    UNDECIDED,
    badgeOf,
    clubSlice,
    keepEdit,
    propose,
    valueText,
    type FieldChange,
    type RowDecision,
    type RowEdits,
  } from './propose.ts'

  let {
    file,
    save,
    oncommitted,
  }: {
    file: ParsedFile
    save: ActiveSave
    /** The import was stored: the result notice, for the squad screen. */
    oncommitted: (notice: string) => void
  } = $props()

  /** Server ADR 0008's statement, once per review (ADR 0016 §9). */
  const CA_PA_STATEMENT =
    'FM hides current and potential ability, so the stars in any file are an estimate, not FM’s figure. Check them before you rely on them.'

  const AMBIGUOUS_WHY = {
    several: 'Several players in your squad share this name.',
    collision: 'Another row in this file matches the same player.',
    target_gone: 'The player you chose has been deleted.',
  } as const

  let decisions: Record<number, RowDecision> = $state({})
  // The save only ever changes by being replaced, so the snapshot is taken
  // per change of `current`, not per keystroke.
  const bundle = $derived($state.snapshot(save.current!.document))
  const club = $derived(bundle.clubs.find((c) => c.id === save.activeClub!.id)!)
  const slice = $derived(clubSlice(bundle, club.id))
  /**
   * Every player this review has seen, so a chosen player deleted by a reload
   * can still be shown, struck through, in the comparison. It only ever grows
   * alongside `slice`.
   */
  const seen = new SvelteMap<string, PlayerWithPositions>()
  $effect.pre(() => {
    for (const member of slice.players) {
      seen.set(member.player.id, member)
    }
  })
  const proposal = $derived(propose(file.rows, slice, decisions))
  const counts = $derived(countsOf(proposal))
  /** The new formation's name and *Make this the active formation* (ADR 0014 §7). */
  let xiChoices: XiChoices = $state({ ...XI_DEFAULTS })
  const xi = $derived(startingXiOf(proposal, bundle, club, xiChoices))

  let active = $state(0)
  const row = $derived(proposal.rows[active]!)
  const decision = $derived(decisions[active] ?? UNDECIDED)
  const comparison = $derived(comparisonOf(row, proposal, slice, decisions, seen))
  const importsAs = $derived(importsAsOf(row, slice))
  const fields = $derived(rowFieldsOf(row.raw, decision.edits))
  /**
   * The last conflict's reload (ADR 0016 §6): what changed elsewhere, and the
   * rows marked ↻ with what each did before. A row leaves `marks` once it is
   * checked. Both are reset by the next reload or a commit.
   */
  let reload: { elsewhere: string } | null = $state(null)
  const marks = new SvelteMap<number, string>()
  /**
   * The ↻ rows still to check, by name. A ↻ row left ambiguous is counted as
   * ambiguous instead: it is checked when it is resolved.
   */
  const unchecked = $derived(
    proposal.rows.filter((r) => marks.has(r.index) && r.group !== 'ambiguous').map((r) => r.name),
  )
  /** The rejections of a batch the save refused (`invalid`), on the rows they belong to. */
  const refused = new SvelteMap<number, readonly Rejection[]>()
  const blocking = $derived(blockingText(counts, unchecked))
  let statementShown = $state(true)
  /** Waiting on the commit: the review is locked. */
  let committing = $state(false)
  /** The commit's batch and notice, kept so Retry resends the same batch. */
  let pending: { commit: Commit; notice: string } | null = null
  let failure: { message: string; retry: boolean } | null = $state(null)
  /**
   * Locked while waiting, and while a failed batch waits to be retried: Retry
   * resends that batch as built, so the decisions it was built from must not
   * change under it. *Back to the review* drops it.
   */
  const locked = $derived.by(() => committing || failure?.retry === true)

  let list: HTMLElement | null = $state(null)
  let detail: HTMLElement | null = $state(null)

  function decide(index: number, change: Partial<RowDecision>): void {
    const decision = decisions[index] ?? UNDECIDED
    decisions[index] = { ...decision, ...change }
    // Choosing a target or leaving the row out is a decision about it, so it
    // checks a ↻ row too.
    if (change.target !== undefined || change.included === false) {
      marks.delete(index)
    }
  }

  /** A ↻ row's badge reads `check` until it is checked (ADR 0016 §1). */
  function rowBadge(r: (typeof proposal.rows)[number]): { text: string; needsDecision: boolean } {
    if (marks.has(r.index)) {
      return { text: 'check', needsDecision: true }
    }
    return badgeOf(r)
  }

  function edit(edits: RowEdits): void {
    decide(row.index, { edits: { ...decision.edits, ...edits } })
  }

  function keep(change: FieldChange): void {
    edit(keepEdit(change))
  }

  function answer(chosen: Answer): void {
    for (const { index, change } of chosen.decisions) {
      decide(index, change)
    }
  }

  async function onListKey(event: KeyboardEvent): Promise<void> {
    const last = proposal.rows.length - 1
    switch (event.key) {
      case 'ArrowDown':
        active = Math.min(last, active + 1)
        break
      case 'ArrowUp':
        active = Math.max(0, active - 1)
        break
      case 'Home':
        active = 0
        break
      case 'End':
        active = last
        break
      case ' ':
        decide(row.index, { included: !row.included })
        break
      case '!': {
        const after = [...proposal.rows.slice(active + 1), ...proposal.rows.slice(0, active + 1)]
        active = after.find((r) => rowBadge(r).needsDecision)?.index ?? active
        break
      }
      case 'Enter':
      case 'ArrowRight':
        event.preventDefault()
        detail!.querySelector<HTMLElement>('button')!.focus()
        return
      default:
        return
    }
    event.preventDefault()
    await tick()
    list!.querySelector(`#import-row-${active}`)!.scrollIntoView({ block: 'nearest' })
  }

  function onDetailKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      list!.focus()
    }
  }

  const FAILURES: Record<Exclude<ImportOutcome['outcome'], 'applied' | 'conflict'>, string> = {
    invalid: 'The save refused this import, and nothing was imported. This is a bug.',
    full: 'There’s no room left to store this import, so nothing was imported.',
    unavailable: 'Couldn’t reach your save, so nothing was imported. Your review is still here.',
    unauthenticated: 'Your session has ended. Sign in again, then retry.',
    outdated: 'Your save is newer than this app, so nothing was imported.',
  }

  async function commit(): Promise<void> {
    const placed = xiNotice(xi)
    pending ??= {
      commit: buildCommit(proposal, slice, { xi, save: bundle, club }),
      notice: placed === null ? importNotice(counts) : `${importNotice(counts)}. ${placed}`,
    }
    const { commit: built, notice } = pending
    // What each row did, to compare against once a conflict has reloaded the save.
    const before = { proposal, slice }
    committing = true
    failure = null
    reload = null
    marks.clear()
    refused.clear()
    const result = await save.importBatch(built.batch)
    committing = false
    if (result.outcome === 'applied') {
      oncommitted(notice)
      return
    }
    const retry = result.outcome === 'unavailable' || result.outcome === 'unauthenticated'
    if (!retry) {
      // The next commit is built against the save as it now is.
      pending = null
    }
    if (result.outcome === 'conflict') {
      // The save is reloaded, so the proposal has recomputed against it.
      for (const [index, was] of reloadMarks(before, { proposal, slice })) {
        marks.set(index, was)
      }
      reload = { elsewhere: changedElsewhere(result.rows, before.slice) }
      const first = proposal.rows.find((r) => marks.has(r.index))
      active = first?.index ?? active
      return
    }
    if (result.outcome === 'invalid') {
      console.error('import batch refused', result.rejections)
      for (const [index, rejections] of refusedRows(built, result.rejections)) {
        refused.set(index, rejections)
      }
    }
    failure = { message: FAILURES[result.outcome], retry }
  }

  /** Drop the failed batch: the next commit is built from the decisions as they then are. */
  function backToReview(): void {
    pending = null
    failure = null
  }
</script>

<section class="review" aria-labelledby="review-heading">
  <div class="review" inert={locked}>
    <header class="grid gap-1">
      <h2 id="review-heading" class="text-lg font-semibold">
        {`Review ${file.name}`}
        <span class="text-sm font-normal text-muted-foreground">{`· ${file.rows.length} rows`}</span
        >
      </h2>
      <p class="text-sm" data-testid="import-counts">
        {`${counts.updated} update · ${counts.unchanged} unchanged · ${counts.added} add · ${counts.ambiguous.length} ambiguous · ${counts.notImported.length} won’t be imported`}
      </p>
    </header>

    {#if statementShown}
      <Alert.Root role="note" class="border-l-4 border-l-(--star-gold)">
        <Alert.Description><b>About ability:</b> {CA_PA_STATEMENT}</Alert.Description>
        <Alert.Action>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Dismiss the note about ability"
            onclick={() => (statementShown = false)}>×</Button
          >
        </Alert.Action>
      </Alert.Root>
    {/if}

    {#if reload !== null}
      <Alert.Root role="alert" class="border-l-4 border-l-(--accent)">
        <Alert.Description data-testid="reload-banner"
          >{reloadBanner(reload.elsewhere, marks.size)}</Alert.Description
        >
      </Alert.Root>
    {/if}

    <section class="xi" aria-labelledby="xi-heading">
      <h3 id="xi-heading" class="text-base font-semibold">Starting XI</h3>
      {#if xi.kind === 'none'}
        <p class="text-muted-foreground">
          Nobody in this file is marked for the starting eleven. Set a row’s Starting XI slot to
          place them.
        </p>
      {:else if xi.kind === 'incomplete'}
        <p class="warn" role="status">
          {`${XI_INCOMPLETE}. It needs 11 players on 11 different slots, one of them GK. Everyone still imports.`}
        </p>
      {:else}
        {@const target = xi.target}
        {#if target.kind === 'existing'}
          <p>
            {`Into ${target.formation.name}${target.active ? ', your active formation' : ''}, the formation with these eleven slots.`}
          </p>
        {:else}
          <p>No formation has these eleven slots, so the import adds one.</p>
          <div class="flex flex-wrap items-end gap-4">
            <Field.Field class="max-w-xs">
              <Field.Label for="xi-name">Formation name</Field.Label>
              <Input
                id="xi-name"
                placeholder={target.defaultName}
                bind:value={
                  () => xiChoices.name ?? target.defaultName,
                  (name) => (xiChoices = { ...xiChoices, name })
                }
              />
            </Field.Field>
            {#if target.offerActive}
              <Field.Field orientation="horizontal" class="w-auto">
                <Checkbox
                  id="xi-active"
                  checked={xiChoices.makeActive}
                  onCheckedChange={(makeActive) => (xiChoices = { ...xiChoices, makeActive })}
                />
                <Field.Label for="xi-active">Make this the active formation</Field.Label>
              </Field.Field>
            {:else}
              <p class="text-muted-foreground">It becomes your active formation.</p>
            {/if}
          </div>
        {/if}
        <ul class="xi-lines" aria-label="What placing the eleven will do">
          {#each xi.lines as line (line)}
            <li>{line}</li>
          {/each}
        </ul>
      {/if}
    </section>

    <div class="split">
      <div class="grid gap-1">
        <div
          bind:this={list}
          class="list"
          role="listbox"
          tabindex="0"
          aria-label="Rows in the file"
          aria-activedescendant={`import-row-${active}`}
          onkeydown={onListKey}
        >
          {#each proposal.rows as r (r.index)}
            {@const badge = rowBadge(r)}
            <!-- The list is the one stop: keys move the active row, a click picks it. -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              id={`import-row-${r.index}`}
              role="option"
              tabindex="-1"
              aria-selected={r.index === active}
              class="option"
              class:active={r.index === active}
              class:off={!r.included}
              onclick={() => {
                active = r.index
                list!.focus()
              }}
            >
              <span aria-hidden="true">{r.included ? '☑' : '☐'}</span>
              <span class="name">{`${marks.has(r.index) ? '↻ ' : ''}${r.name}`}</span>
              <span class="badge" class:needs={badge.needsDecision}
                >{`${badge.needsDecision ? '! ' : ''}${badge.text}`}</span
              >
            </div>
          {/each}
        </div>
        <p class="text-xs text-muted-foreground" aria-hidden="true">
          ↑↓ move · Space tick · Enter details · ! next that needs you · Esc back
        </p>
      </div>

      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <section
        bind:this={detail}
        class="detail"
        aria-labelledby="row-heading"
        onkeydown={onDetailKey}
      >
        <h3 id="row-heading" class="text-base font-semibold">
          <span>{row.name}</span>
          <span class="text-xs font-normal text-muted-foreground"
            >{`row ${row.index + 1} of ${file.rows.length}`}</span
          >
        </h3>

        {#if marks.has(row.index)}
          <div class="reload-box" role="group" aria-label="Changed by the reload">
            <p><b>↻ The reload changed this row</b></p>
            <p><span class="text-muted-foreground">Before:</span> {marks.get(row.index)}</p>
            <p><span class="text-muted-foreground">Now:</span> {rowSummary(row, slice)}</p>
            {#if row.group === 'ambiguous'}
              <p class="why">Still needs a decision</p>
            {:else}
              <Button size="sm" variant="outline" onclick={() => marks.delete(row.index)}
                >Mark as checked</Button
              >
            {/if}
          </div>
        {/if}

        <Field.Field orientation="horizontal">
          <Checkbox
            id="import-this-row"
            checked={row.included}
            onCheckedChange={(included) => decide(row.index, { included })}
          />
          <Field.Label for="import-this-row">Import this row</Field.Label>
        </Field.Field>

        {#if refused.has(row.index)}
          <div class="why">
            <p>The save refused this row:</p>
            <ul>
              {#each refused.get(row.index)! as rejection, i (i)}
                <li>{rejection.message}</li>
              {/each}
            </ul>
          </div>
        {/if}

        {#if row.group === 'rejected'}
          <!-- Rejections with no field in the pane to fix them, listed above the fields. -->
          {@const unplaced = row.rejections.filter((r) => paneFieldOf(r) === null)}
          <div class="why">
            <p>Won’t be imported until fixed. Each problem is under its field below.</p>
            {#if unplaced.length > 0}
              <ul>
                {#each unplaced as rejection, i (i)}
                  <li>{rejection.message}</li>
                {/each}
              </ul>
            {/if}
          </div>
        {:else if row.group === 'ambiguous' && row.included}
          <p class="why">{`${AMBIGUOUS_WHY[row.reason]} Untick it to leave it out.`}</p>
        {/if}

        {#if comparison !== null}
          <Comparison {comparison} onanswer={answer} />
        {/if}

        <ImportsAs
          {importsAs}
          name={row.name}
          options={targetOptions(row, proposal, slice)}
          value={targetKey(decision.target)}
          onpick={(key) => decide(row.index, { target: targetOf(key) })}
        />

        {#if row.group === 'update' && row.included}
          {#if row.diff.length === 0}
            <p class="text-muted-foreground">
              No changes: everything the file says matches your squad.
            </p>
          {:else}
            <h4 class="text-sm font-semibold">Changes</h4>
            <ul class="diff">
              {#each row.diff as change (change.field)}
                {@const from = valueText(change.field, change.from)}
                <li>
                  <span class="text-muted-foreground">{FIELD_LABELS[change.field]}</span>
                  <s>{from}</s>
                  <span aria-hidden="true">→</span>
                  <b>{valueText(change.field, change.to)}</b>
                  {#if !change.comparable}
                    <span class="warn">different scale — not comparable</span>
                  {:else if change.lower}
                    <span class="warn">▼ lower than now</span>
                  {/if}
                  <Button size="sm" variant="outline" onclick={() => keep(change)}
                    >{`Keep ${from}`}</Button
                  >
                </li>
              {/each}
            </ul>
          {/if}
        {/if}

        {#key row.index}
          <RowFields
            {fields}
            rejections={row.group === 'rejected' ? row.rejections : []}
            outOfPosition={outOfPosition(row)}
            onedit={edit}
          />
        {/key}
      </section>
    </div>
  </div>

  <div class="commit">
    {#if failure}
      <Alert.Root variant="destructive">
        <Alert.Description>{failure.message}</Alert.Description>
      </Alert.Root>
    {/if}
    {#if blocking !== null}
      <span class="why">{blocking}</span>
    {:else}
      <span>{`${importNotice(counts)}.`}</span>
    {/if}
    <Button disabled={!canCommit(counts, unchecked, xi) || committing} onclick={commit}>
      {committing ? 'Importing…' : failure?.retry ? 'Retry' : 'Import'}
    </Button>
    {#if failure?.retry && !committing}
      <Button variant="outline" onclick={backToReview}>Back to the review</Button>
    {/if}
  </div>
</section>

<style>
  .review {
    display: grid;
    gap: var(--space-3);
  }
  .split {
    display: grid;
    grid-template-columns: minmax(16rem, 22rem) 1fr;
    gap: var(--space-4);
    align-items: start;
  }
  @media (width < 48rem) {
    .split {
      grid-template-columns: 1fr;
    }
  }
  .list {
    max-height: 70vh;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
  }
  .list:focus-visible {
    outline: 2px solid var(--accent);
  }
  .option {
    display: grid;
    grid-template-columns: 1.4em 1fr auto;
    gap: var(--space-1);
    padding: 3px 6px;
    cursor: pointer;
  }
  .active {
    background: var(--selected);
  }
  .list:focus .active {
    box-shadow: inset 3px 0 var(--accent);
  }
  .off .name {
    text-decoration: line-through;
    opacity: 0.6;
  }
  .badge {
    align-self: center;
    padding: 0 6px;
    border-radius: 8px;
    background: var(--surface-2);
    font-size: var(--text-xs);
  }
  .badge.needs {
    background: var(--error);
    color: var(--bg);
  }
  .detail {
    display: grid;
    gap: var(--space-2);
    align-content: start;
    font-size: var(--text-sm);
  }
  .reload-box {
    display: grid;
    gap: var(--space-1);
    justify-items: start;
    padding: var(--space-2);
    border: 1px solid var(--accent);
    border-radius: var(--radius-md);
  }
  .why,
  .warn {
    color: var(--error);
  }
  .diff {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .diff li {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    align-items: baseline;
  }
  .xi {
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .xi-lines {
    display: grid;
    gap: 2px;
    margin: 0;
    padding-left: 1.2em;
  }
  .commit {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: center;
    justify-content: flex-end;
    padding: var(--space-2) 0;
    border-top: 1px solid var(--border);
    background: var(--bg);
    font-size: var(--text-sm);
  }
</style>
