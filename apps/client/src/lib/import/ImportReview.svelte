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
  import { SvelteMap, SvelteSet } from 'svelte/reactivity'
  import type { Rejection } from '@thoross/fm-squad-planner-shared'
  import * as Accordion from '@thoross/fm-squad-planner-design-system/ui/accordion'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Icon, Nation, StarRow } from '@thoross/fm-squad-planner-design-system'
  import { ratingDisplay } from '@thoross/fm-squad-planner-design-system/values'
  import { Button, buttonVariants } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as DropdownMenu from '@thoross/fm-squad-planner-design-system/ui/dropdown-menu'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { session } from '#lib/auth/session.svelte.ts'
  import type { ActiveSave, ImportOutcome } from '#lib/save/active-save.svelte.ts'
  import type { PlayerWithPositions } from '#lib/players/squad.ts'
  import { formatPositions } from '#lib/positions/notation.ts'
  import {
    blockingText,
    buildCommit,
    canCommit,
    countsOf,
    importNotice,
    refusedRows,
    type Commit,
  } from './batch.ts'
  import { bulkActions, type BulkAction } from './bulk.ts'
  import Changes from './Changes.svelte'
  import Comparison from './Comparison.svelte'
  import Panel from './Panel.svelte'
  import RatingText from './RatingText.svelte'
  import {
    comparisonOf,
    importsAsOf,
    whyOf,
    targetKey,
    targetOf,
    targetOptions,
    type Answer,
  } from './comparison.ts'
  import ImportsAs from './ImportsAs.svelte'
  import RowFields from './RowFields.svelte'
  import { paneFieldOf, rowFieldsOf } from './row-fields.ts'
  import { changedElsewhere, reloadMarks, rowSummary } from './reload.ts'
  import {
    XI_DEFAULTS,
    XI_INCOMPLETE,
    outOfPosition,
    startingXiOf,
    xiNotice,
    xiSummary,
    xiUnplacedText,
    type XiChoices,
  } from './starting-xi.ts'
  import type { ParsedFile } from './decode.ts'
  import { PASTED_NAME } from './paste.ts'
  import {
    UNDECIDED,
    arrivesWith,
    badgeOf,
    clubSlice,
    keepEdit,
    propose,
    stillKept,
    suppliedFields,
    undoKeep,
    type FieldChange,
    type RowDecision,
    type RowEdits,
  } from './propose.ts'
  import { REVIEW_TABS, reviewSummary, startAgainText, type ReviewTabKey } from './review.ts'
  import ImportAlert from '#lib/components/Import/ImportAlert.svelte'
  import StartingXI from '#lib/components/Import/StartingXI.svelte'

  let {
    file,
    save,
    oncommitted,
    onstartagain,
  }: {
    file: ParsedFile
    save: ActiveSave
    /** The import was stored: the result notice, for the squad screen. */
    oncommitted: (notice: string) => void
    /** Start again? was confirmed: drop the review and go back to pick or paste a file. */
    onstartagain: () => void
  } = $props()

  /** What the file was, as the subtitle names it. */
  const source = $derived(file.name === PASTED_NAME ? 'Pasted JSON' : file.name)
  let startingAgain = $state(false)

  /** Server ADR 0008's statement, once per review (ADR 0016 §9). */
  const CA_PA_STATEMENT =
    'FM hides current and potential ability, so the stars in any file are an estimate, not FM’s figure. Check them before you rely on them.'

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
   * The fields each row was told to keep, for *Keeping … · Undo*. One still
   * shows only while the row's edits hold the squad's value.
   */
  const keptByRow = new SvelteMap<number, readonly FieldChange[]>()
  const kept = $derived(
    (keptByRow.get(active) ?? []).filter((change) => stillKept(change, decision.edits)),
  )
  const why = $derived(whyOf(row, slice))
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
  /**
   * *Correct this row* opens on arriving at a row that can't import as it is,
   * and then stays as the user leaves it: fixing the row mustn't fold it away.
   */
  let correcting: string | undefined = $state()
  let correctingRow = -1
  $effect.pre(() => {
    if (row.index !== correctingRow) {
      correctingRow = row.index
      correcting = row.group === 'rejected' || refused.has(row.index) ? 'correct' : undefined
    }
  })
  const blocking = $derived(blockingText(counts, unchecked))
  /** Rows that block Import: included ambiguous rows, then ↻ rows still to check. */
  const isBlocker = (r: (typeof proposal.rows)[number]): boolean =>
    (r.included && r.group === 'ambiguous') || (marks.has(r.index) && r.group !== 'ambiguous')
  const blockers = $derived(proposal.rows.filter(isBlocker))
  const summary = $derived(
    reviewSummary(
      blockers.length,
      proposal.rows.filter((r) => rowBadge(r).needsDecision && !isBlocker(r)).length,
    ),
  )

  let tab: ReviewTabKey = $state('all')
  const tabs = $derived(
    REVIEW_TABS.map((t) => ({
      ...t,
      rows: proposal.rows.filter((r) => t.shows(r, rowBadge(r).needsDecision)),
    })),
  )
  /** The rows on the chosen tab, in file order. */
  const onTab = $derived(tabs.find((t) => t.key === tab)!.rows)
  /** The row last answered: it stays in the list while it is active. */
  let held: number | null = $state(null)
  /** Rows on this tab that Resolve all… answered: they stay in the list until it changes. */
  const bulkHeld = new SvelteSet<number>()
  /**
   * What the list shows: the tab's rows, and a row you answer until you move
   * off it or change tab, so answering a row never hides it from under you
   * (ADR 0016 §1). Rows answered together stay until you change tab.
   */
  const visible = $derived(
    proposal.rows.filter(
      (r) => onTab.includes(r) || bulkHeld.has(r.index) || (r.index === held && held === active),
    ),
  )
  const activeShown = $derived(visible.some((r) => r.index === active))
  const bulk = $derived(bulkActions(proposal.rows, decisions))
  /** The last Resolve all… action, and what Undo puts back: each row's answer and ↻ mark. */
  let applied: {
    done: string
    before: { index: number; answer: Partial<RowDecision>; mark: string | undefined }[]
  } | null = $state(null)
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
    setDecision(index, change)
    held = index
    // An answer given by hand since the last Resolve all… is no longer its to undo.
    if (applied !== null && (change.target !== undefined || change.included !== undefined)) {
      const before = applied.before.filter((b) => b.index !== index)
      applied = before.length === 0 ? null : { ...applied, before }
    }
  }

  function setDecision(index: number, change: Partial<RowDecision>): void {
    decisions[index] = { ...(decisions[index] ?? UNDECIDED), ...change }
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

  /** The active row's kept fields, less `change`'s. */
  const keptBesides = (change: FieldChange) =>
    (keptByRow.get(row.index) ?? []).filter((c) => c.field !== change.field)

  function keep(change: FieldChange): void {
    keptByRow.set(row.index, [...keptBesides(change), change])
    edit(keepEdit(change))
  }

  function undo(change: FieldChange): void {
    keptByRow.set(row.index, keptBesides(change))
    decide(row.index, { edits: undoKeep(change, decision.edits) })
  }

  function answer(chosen: Answer): void {
    for (const { index, change } of chosen.decisions) {
      decide(index, change)
    }
  }

  function applyBulk(action: BulkAction): void {
    const shown = new Set(visible.map((r) => r.index))
    applied = {
      done: action.done,
      before: action.decisions.map(({ index }) => {
        const { included, target } = decisions[index] ?? UNDECIDED
        return { index, answer: { included, target }, mark: marks.get(index) }
      }),
    }
    for (const { index, change } of action.decisions) {
      setDecision(index, change)
      if (shown.has(index)) {
        bulkHeld.add(index)
      }
    }
  }

  /** Put back the answers from before the last action. Answers and values given since stay. */
  function undoBulk(): void {
    for (const { index, answer, mark } of applied!.before) {
      setDecision(index, answer)
      if (mark !== undefined) {
        marks.set(index, mark)
      }
    }
    applied = null
    if (!activeShown) {
      active = visible[0]?.index ?? active
    }
    // Undo goes with its line, so focus moves to the rows it put back.
    list!.focus()
  }

  function showTab(key: ReviewTabKey): void {
    if (key !== tab) {
      tab = key
      bulkHeld.clear()
    }
  }

  /** Show `key`'s rows, moving to its first row if the active one isn't among them. */
  function chooseTab(key: ReviewTabKey): void {
    showTab(key)
    held = null
    if (!onTab.some((r) => r.index === active)) {
      active = onTab[0]?.index ?? active
    }
  }

  async function onTabKey(event: KeyboardEvent): Promise<void> {
    const at = REVIEW_TABS.findIndex((t) => t.key === tab)
    const to = {
      ArrowLeft: (at + REVIEW_TABS.length - 1) % REVIEW_TABS.length,
      ArrowRight: (at + 1) % REVIEW_TABS.length,
      Home: 0,
      End: REVIEW_TABS.length - 1,
    }[event.key]
    if (to === undefined) {
      return
    }
    event.preventDefault()
    chooseTab(REVIEW_TABS[to]!.key)
    await tick()
    document.getElementById(`import-tab-${tab}`)?.focus()
  }

  /** Go to `r`, on a tab that shows it, and into its details. */
  async function resolve(r: (typeof proposal.rows)[number]): Promise<void> {
    if (!onTab.includes(r)) {
      showTab('needs')
    }
    active = r.index
    await tick()
    detail!.querySelector<HTMLElement>('button')!.focus()
  }

  async function onListKey(event: KeyboardEvent): Promise<void> {
    // An empty tab has no row to act on; ! still finds one on another tab.
    if (visible.length === 0 && event.key !== '!') {
      return
    }
    switch (event.key) {
      // The tab's rows are in file order, so the next one down has the next index up.
      case 'ArrowDown':
        active = visible.find((r) => r.index > active)?.index ?? active
        break
      case 'ArrowUp':
        active = visible.findLast((r) => r.index < active)?.index ?? active
        break
      case 'Home':
        active = visible[0]!.index
        break
      case 'End':
        active = visible.at(-1)!.index
        break
      case ' ':
        decide(row.index, { included: !row.included })
        break
      case '!': {
        const after = [...proposal.rows.slice(active + 1), ...proposal.rows.slice(0, active + 1)]
        const next = after.find((r) => rowBadge(r).needsDecision)
        if (next !== undefined) {
          active = next.index
          showTab(onTab.includes(next) ? tab : 'needs')
        }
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
    list!.querySelector(`#import-row-${active}`)?.scrollIntoView({ block: 'nearest' })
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
    unauthenticated: 'Your session has ended, so nothing was imported.',
    outdated: 'Your save is newer than this app, so nothing was imported.',
    rate_limited: 'Your account has reached a limit, so nothing was imported. Try again later.',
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
    const answer = await save.importBatch(built.batch)
    // An earlier change can find the session over before the import is sent.
    const result: ImportOutcome =
      answer.outcome === 'unavailable' && session.expired ? { outcome: 'unauthenticated' } : answer
    committing = false
    if (result.outcome === 'applied') {
      oncommitted(notice)
      return
    }
    const retry = result.outcome === 'unavailable' || result.outcome === 'rate_limited'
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
      // What it would put back was read against the save before the reload.
      applied = null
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
    failure = { message: failureMessage(result), retry }
  }

  type Failed = Exclude<ImportOutcome, { outcome: 'applied' | 'conflict' }>

  /** The account's reason where it gave one (server ADRs 0022 §4, 0023 §7). */
  const failureMessage = (result: Failed): string => {
    if (result.outcome === 'full' && save.mode === 'account') {
      return 'This import would take your account past 10 MiB, the most it can hold, so nothing was imported.'
    }
    const refusal = 'refusal' in result ? result.refusal : undefined
    return refusal === undefined
      ? FAILURES[result.outcome]
      : `${refusal.title}, so nothing was imported. ${refusal.text}`
  }

  /** Drop the failed batch: the next commit is built from the decisions as they then are. */
  function backToReview(): void {
    pending = null
    failure = null
  }
</script>

<section class="review" aria-labelledby="review-heading">
  <div class="review" inert={locked}>
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="grid gap-1">
        <h1 id="review-heading">Review import</h1>
        <p class="text-sm text-muted-foreground">
          {`${source} · ${file.rows.length} rows, in the order the file lists them`}
        </p>
      </div>
      <Button variant="outline" size="sm" onclick={() => (startingAgain = true)}>
        Start again…
      </Button>
    </header>

    <ImportAlert {CA_PA_STATEMENT} {marks} bind:statementShown {reload} />

    <Accordion.Root type="single" class="xi">
      <Accordion.Item value="xi" class="border-b-0">
        <Accordion.Trigger class="px-3">{xiSummary(xi)}</Accordion.Trigger>
        <Accordion.Content class="px-3">
          <StartingXI
            bind:xiChoices
            {xi}
            {XI_INCOMPLETE}
            unplaced={xiUnplacedText(
              xi,
              proposal.rows.filter((r) => r.included && r.group !== 'rejected').length,
            )}
          />
        </Accordion.Content>
      </Accordion.Item>
    </Accordion.Root>

    <div class="tab-row">
      <!-- One Tab stop; ←/→/Home/End move between the tabs and choose them. -->
      <div role="tablist" aria-label="Show rows" class="tabs" tabindex="-1" onkeydown={onTabKey}>
        {#each tabs as t (t.key)}
          <button
            type="button"
            role="tab"
            id={`import-tab-${t.key}`}
            aria-selected={t.key === tab}
            aria-controls="import-rows"
            tabindex={t.key === tab ? 0 : -1}
            class="tab"
            onclick={() => chooseTab(t.key)}
          >
            {#if t.key === 'needs'}<span class="needs-mark" aria-hidden="true">!</span>{/if}
            {`${t.label} · ${t.rows.length}`}
          </button>
        {/each}
      </div>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger class={buttonVariants({ variant: 'outline', size: 'sm' })}>
          Resolve all… <Icon name="chevron-down" size="sm" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-85 max-w-[calc(100vw-1rem)]">
          <DropdownMenu.Label>
            {`Needs you · ${tabs.find((t) => t.key === 'needs')!.rows.length}`}
          </DropdownMenu.Label>
          {#each bulk as group, i (i)}
            {#if i > 0}<DropdownMenu.Separator />{/if}
            {#each group as action (action.label)}
              <DropdownMenu.Item
                disabled={action.decisions.length === 0}
                onSelect={() => applyBulk(action)}
              >
                <span>{action.label}</span>
                <span class="ml-auto tabular-nums">{action.decisions.length}</span>
              </DropdownMenu.Item>
            {/each}
          {/each}
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Rows you’ve already answered stay as they are.</DropdownMenu.Label>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>

    <div class="split">
      <div
        class="grid gap-1"
        id="import-rows"
        role="tabpanel"
        aria-labelledby={`import-tab-${tab}`}
      >
        <!-- Always there, so the result is announced; out of the grid while empty. -->
        <div class={applied === null ? 'absolute' : 'flex items-start gap-2'}>
          <p role="status" class="grow py-1 text-sm">{applied?.done}</p>
          {#if applied !== null}
            <Button variant="ghost" size="sm" onclick={undoBulk}>Undo</Button>
          {/if}
        </div>
        <div class="list-head" aria-hidden="true">
          <span></span><span>Row</span><span>Player</span><span>Ability</span><span>Status</span>
        </div>
        <div
          bind:this={list}
          class="list"
          role="listbox"
          tabindex="0"
          aria-label="Rows in the file"
          aria-activedescendant={activeShown ? `import-row-${active}` : undefined}
          onkeydown={onListKey}
        >
          {#each visible as r (r.index)}
            {@const badge = rowBadge(r)}
            {@const ability =
              r.row === null
                ? null
                : ratingDisplay({
                    kind: 'current_ability',
                    stars: r.row.current_ability_stars,
                    scale: r.row.current_ability_scale,
                  })}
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
              <span class="tick">
                {#if r.included}<Icon name="check" size="sm" />{/if}
              </span>
              <span class="num">{r.index + 1}</span>
              <span class="name">{`${marks.has(r.index) ? '↻ ' : ''}${r.name}`}</span>
              <span class="ability">
                {#if ability !== null}
                  <StarRow halves={ability.halves} size="sm" />
                  <span class="sr-only">{ability.text}</span>
                {/if}
              </span>
              <span
                class="badge"
                class:needs={badge.needsDecision}
                class:quiet={!badge.needsDecision && (badge.text === 'unchanged' || !r.included)}
              >
                {`${badge.needsDecision ? '! ' : ''}${badge.text}`}
              </span>
            </div>
          {/each}
        </div>
        {#if visible.length === 0}
          <p class="empty">No rows on this tab.</p>
        {/if}
        <p class="text-xs text-muted-foreground" aria-hidden="true">
          ↑↓ move · Space ticks · Enter goes to its details, Esc comes back · ! next that needs you
          · ←→ on the tabs
        </p>
      </div>

      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <section
        bind:this={detail}
        class="detail"
        aria-labelledby="row-heading row-position"
        onkeydown={onDetailKey}
      >
        <header class="row-head">
          <div class="grid gap-0.5">
            <h3 id="row-heading" class="text-base font-semibold">{row.name}</h3>
            <p class="meta">
              {#if fields.nationality !== null}<Nation code={fields.nationality} dense />{/if}
              {#if fields.age !== null}<span>{fields.age}</span>{/if}
              {#if fields.positions.length > 0}
                {#if fields.nationality !== null || fields.age !== null}
                  <span aria-hidden="true">·</span>
                {/if}
                <span>{formatPositions(fields.positions)}</span>
              {/if}
            </p>
          </div>
          <span id="row-position" class="meta">
            {`Row ${row.index + 1} of ${file.rows.length}`}
          </span>
          <Field.Field orientation="horizontal" class="w-auto">
            <Checkbox
              id="import-this-row"
              checked={row.included}
              onCheckedChange={(included) => decide(row.index, { included })}
            />
            <Field.Label for="import-this-row">Import this row</Field.Label>
          </Field.Field>
        </header>

        {#if marks.has(row.index)}
          <div class="reload-box" role="group" aria-label="Changed by the reload">
            <p><b>↻ The reload changed this row</b></p>
            <p><span class="text-muted-foreground">Before:</span> {marks.get(row.index)}</p>
            <p><span class="text-muted-foreground">Now:</span> {rowSummary(row, slice)}</p>
            {#if row.group === 'ambiguous'}
              <p class="why">Still needs a decision</p>
            {:else}
              <Button size="sm" variant="outline" onclick={() => marks.delete(row.index)}>
                Mark as checked
              </Button>
            {/if}
          </div>
        {/if}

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
        {:else if why !== null}
          <p>{why}</p>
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
          {#if row.diff.length === 0 && kept.length === 0}
            <p class="text-muted-foreground">
              No changes: everything the file says matches your squad.
            </p>
          {:else}
            <Changes diff={row.diff} {kept} currency={slice.currency} onkeep={keep} onundo={undo} />
          {/if}
          {#if row.diff.length > 0 || kept.length > 0}
            <!-- Fields the file gives that match the squad, beyond the table's. An
                 update is only ever proposed from a parsed row. -->
            {@const matching = suppliedFields(row.row!).length - row.diff.length - kept.length}
            <p class="text-muted-foreground">
              {`${matching} other ${matching === 1 ? 'field matches' : 'fields match'} your squad. Fields the file leaves empty are never cleared.`}
            </p>
          {/if}
        {:else if row.group === 'add' && row.included && row.possible_match === null && row.row !== null}
          {@const arrival = arrivesWith(row.row, slice.currency)}
          <Panel title="Arrives with">
            {#snippet children(titleId)}
              <dl class="arrives" aria-labelledby={titleId}>
                {#each arrival as line (line.label)}
                  <dt>{line.label}</dt>
                  <dd>
                    {#if line.rating === undefined}{line.text}{:else}<RatingText
                        rating={line.rating}
                      />{/if}
                  </dd>
                {/each}
              </dl>
            {/snippet}
          </Panel>
        {/if}

        {#key row.index}
          <Accordion.Root type="single" class="correct" bind:value={correcting}>
            <Accordion.Item value="correct" class="border-b-0">
              <Accordion.Trigger class="px-3">Correct this row</Accordion.Trigger>
              <Accordion.Content class="grid gap-3 px-3">
                <p class="text-muted-foreground">
                  What you set here replaces the file’s value in the import. Your squad still
                  changes only when you press Import.
                </p>
                <RowFields
                  {fields}
                  rejections={row.group === 'rejected' ? row.rejections : []}
                  outOfPosition={outOfPosition(row)}
                  onedit={edit}
                />
              </Accordion.Content>
            </Accordion.Item>
          </Accordion.Root>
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
    <div class="grid gap-0.5" data-testid="review-summary">
      {#if summary !== null}
        <span class="why">{summary}</span>
      {/if}
      {#if blocking !== null}
        <span class="why">{blocking}</span>
      {:else}
        <span>{`${importNotice(counts)}.`}</span>
      {/if}
    </div>
    <span class="grow"></span>
    {#if blockers[0] !== undefined && !locked}
      <Button variant="ghost" onclick={() => resolve(blockers[0]!)}>
        {`Resolve ${blockers[0].name}`} <span aria-hidden="true">→</span>
      </Button>
    {/if}
    <Button disabled={!canCommit(counts, unchecked, xi) || committing} onclick={commit}>
      {committing ? 'Importing…' : failure?.retry ? 'Retry' : 'Import'}
    </Button>
    {#if failure?.retry && !committing}
      <Button variant="outline" onclick={backToReview}>Back to the review</Button>
    {/if}
  </div>
</section>

<AlertDialog.Root bind:open={startingAgain}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Start again?</AlertDialog.Title>
      <AlertDialog.Description>{startAgainText(decisions)}</AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Keep reviewing</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={onstartagain}>
        Start again
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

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
    scrollbar-gutter: stable;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);

    &:focus-visible {
      outline: 2px solid var(--accent);
    }
  }
  /* ✓ · row number · name · stars · status pill, as Figma's Review Row. No track
     depends on a row's font or contents, so every row lines up with the heading.
     In px like the text they hold: in rem, enlarged browser text squeezes the name out. */
  .option,
  .list-head {
    display: grid;
    grid-template-columns:
      16px 26px minmax(0, 1fr) calc(5 * var(--star-sm) + 4 * var(--space-0))
      96px;
    gap: var(--space-2);
    align-items: center;
    padding: 4px 8px;

    @media (width < 24rem) {
      column-gap: var(--space-1);
    }
  }
  .option {
    border-top: 1px solid var(--border);
    cursor: pointer;
  }
  .list-head {
    /* The list's border, which the heading sits outside. */
    padding-inline: 9px;
    /* Keeps the same room for a scrollbar as the list; the gutter needs the overflow. */
    overflow: hidden;
    scrollbar-gutter: stable;
    font-size: var(--text-xs);
    font-weight: 600;
  }
  .num {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  .tick {
    display: inline-flex;
  }
  .ability {
    display: inline-flex;
  }
  .empty {
    padding: var(--space-2);
    color: var(--text-muted);
  }
  .tab-row {
    display: flex;
    min-width: 0;
    gap: var(--space-2);
    align-items: center;
    border-bottom: 1px solid var(--border);
  }
  .tabs {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    gap: var(--space-1);
    scrollbar-width: none;
  }
  .tab {
    margin-bottom: -1px;
    padding: var(--space-2) var(--space-3);
    border-bottom: 2px solid transparent;
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;

    &[aria-selected='true'] {
      border-color: var(--accent);
      color: var(--text);
      font-weight: 600;
    }
    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -2px;
    }
  }
  .needs-mark {
    color: var(--error);
  }
  .active {
    background: var(--selected);
  }
  .list:focus .active {
    box-shadow: inset 3px 0 var(--accent);
  }
  .name {
    overflow-wrap: anywhere;
  }
  .off .name {
    text-decoration: line-through;
    opacity: 0.6;
  }
  /* Figma's Status Pill: Default (info), Neutral and Danger. */
  .badge {
    justify-self: end;
    padding: 0 6px;
    border: 1px solid var(--pill-info-edge);
    border-radius: 8px;
    background: var(--pill-info-bg);
    font-size: var(--text-xs);
    white-space: nowrap;

    &.quiet {
      border-color: var(--border);
      background: var(--surface-2);
    }
    &.needs {
      border-color: var(--error);
      background: var(--error);
      color: var(--bg);
    }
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
  .why {
    color: var(--error);
  }
  .row-head {
    display: grid;
    grid-template-columns: 1fr auto auto;
    gap: var(--space-3);
    align-items: start;
    padding-bottom: var(--space-2);
    border-bottom: 1px solid var(--border);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    align-items: center;
    color: var(--text-muted);
    font-size: var(--text-xs);
  }
  .arrives {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-1) var(--space-4);
    margin: 0;
    padding: var(--space-2) var(--space-3);

    & dt {
      color: var(--text-muted);
    }
    & dd {
      margin: 0;
    }
  }
  :global(.xi),
  :global(.correct) {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    font-size: var(--text-sm);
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
