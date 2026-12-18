<!-- A player's positions, picked on a pitch laid out like FM's tactics screen
     (ADR 0015 §1). One Tab stop: an ARIA grid with a roving tabindex, where
     aria-selected means the code is in the set. Enter is not the grid's, so it
     is forwarded as a submit to the surrounding form, and Esc is left to
     propagate to a modal. The empty set is allowed here; the caller refuses
     it at save (§3). The `base-positions` variant shows only the 14 base
     positions, for a player's own positions (§1, amended). A grid can't be
     aria-invalid, so an invalid one is marked for styling only. -->
<script lang="ts">
  import { positionGroupOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import {
    BASE_PITCH,
    PITCH,
    entryCode,
    move,
    take,
    typeAhead,
    type Direction,
    type Typed,
  } from '#lib/positions/pitch.ts'
  import { describedBy, type ErrorState } from './error-state.ts'
  import { submitOnEnter } from './submit-on-enter.ts'

  let {
    label,
    value = $bindable([]),
    compact = false,
    variant = 'slot-codes',
    'aria-invalid': invalid,
    'aria-describedby': describedby,
  }: ErrorState & {
    label: string
    /** The chosen slot codes, in catalogue order. May be empty. */
    value?: SlotCode[]
    /** The small size, for a row of the import review (§2). */
    compact?: boolean
    /**
     * `slot-codes` shows the 24 slot codes. `base-positions` shows the 14 base
     * positions, for a player's own positions; the side-of-centre slots are a
     * formation's.
     */
    variant?: 'slot-codes' | 'base-positions'
  } = $props()

  const id = $props.id()
  const pitch = $derived(variant === 'base-positions' ? BASE_PITCH : PITCH)
  const chosen = $derived(new Set(value))
  /** Columns with no position in them, which a phone drops (Figma's 3-column base pitch). */
  const emptyColumns = $derived(
    new Set(pitch[0].flatMap((_, c) => (pitch.every((row) => row[c] === null) ? [c] : []))),
  )
  let grid: HTMLElement
  const cellElementOf = (code: SlotCode) =>
    grid.querySelector<HTMLElement>(`[data-code="${code}"]`)!
  const nameOf = (code: SlotCode) => `${code}, ${positionGroupOf(code)}`

  /** The cursor while focus is in the grid; `null` once it leaves. */
  let cursor: SlotCode | null = $state(null)
  const current = $derived(cursor ?? entryCode(value, pitch))
  let typed: Typed | null = null

  /** Move focus into the grid, onto its cursor. */
  export function focus() {
    cellElementOf(current).focus()
  }

  function goTo(code: SlotCode) {
    cursor = code
    cellElementOf(code).focus()
  }

  const ARROWS: Record<string, Direction> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
  }

  function onkeydown(event: KeyboardEvent) {
    if (submitOnEnter(event) || event.ctrlKey || event.metaKey || event.altKey) {
      return
    }
    if (event.key in ARROWS) {
      event.preventDefault()
      goTo(move(current, ARROWS[event.key], pitch))
    } else if (event.key === ' ') {
      event.preventDefault()
      value = take(value, current, event.shiftKey, pitch)
    } else if (/^[a-z]$/i.test(event.key)) {
      event.preventDefault()
      const jump = typeAhead(typed, event.key, Date.now(), pitch)
      typed = jump.typed
      if (jump.code) {
        goTo(jump.code)
      }
    }
  }

  function onfocusout(event: FocusEvent) {
    if (!(event.currentTarget as Element).contains(event.relatedTarget as Node | null)) {
      cursor = null
    }
  }
</script>

<div class="field" class:compact>
  {#if !compact}
    <span class="label" id="{id}-label">{label}</span>
  {/if}
  <div
    bind:this={grid}
    class="pitch"
    style:--columns={pitch[0].length - emptyColumns.size}
    role="grid"
    aria-multiselectable="true"
    aria-labelledby={compact ? undefined : `${id}-label`}
    aria-label={compact ? label : undefined}
    aria-describedby={describedBy(compact ? undefined : `${id}-hint`, describedby)}
    data-invalid={invalid}
    tabindex="-1"
    {onkeydown}
    {onfocusout}
  >
    {#each pitch as row, r (r)}
      <div class="row" role="row">
        {#each row as code, c (c)}
          {#if code}
            <!-- The grid handles every cell's keys, as one Tab stop. -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              class="cell"
              data-code={code}
              role="gridcell"
              tabindex={code === current ? 0 : -1}
              aria-selected={chosen.has(code)}
              aria-label={nameOf(code)}
              onfocus={() => (cursor = code)}
              onclick={(event) => (value = take(value, code, event.shiftKey, pitch))}
            >
              {code}
            </div>
          {:else}
            <div
              class="gap"
              class:empty-column={emptyColumns.has(c)}
              role="gridcell"
              aria-hidden="true"
            ></div>
          {/if}
        {/each}
      </div>
    {/each}
  </div>
  {#if !compact}
    <span class="hint" id="{id}-hint">
      Arrows move · Space toggles · Shift+Space the whole group · type a code to jump
    </span>
  {/if}
</div>

<style>
  .field {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
    --cell-width: 3.25rem;
    --cell-height: 1.75rem;
    --cell-gap: 3px;
  }
  .compact {
    --cell-width: 1.875rem;
    --cell-height: 1rem;
    --cell-gap: 1px;
  }
  .label {
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .pitch {
    display: grid;
    gap: var(--cell-gap);
    padding: calc(var(--cell-gap) * 2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface-2);

    &[data-invalid] {
      border-color: var(--error);
    }
    &:focus-within {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
  }
  .row {
    display: grid;
    grid-template-columns: repeat(5, var(--cell-width));
    gap: var(--cell-gap);
  }
  .cell,
  .gap {
    height: var(--cell-height);
  }
  .cell {
    display: grid;
    place-items: center;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text);
    font: 600 var(--text-xs) / 1 var(--font-mono);
    cursor: pointer;
    user-select: none;

    &[aria-selected='true'] {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--bg);
    }
    &:focus-visible {
      outline: 2px solid var(--text);
      outline-offset: 1px;
    }
  }
  .compact .cell {
    font-size: 0.5rem;
  }
  /* Phone: 44px tall cells, up to 72 wide, shrinking so the pitch fits the
     screen, 8px apart, and no empty columns. */
  @media (width < 40rem) {
    .field:not(.compact) {
      --cell-width: minmax(0, 4.5rem);
      --cell-height: 2.75rem;
      --cell-gap: var(--space-2);
      justify-items: stretch;
      max-width: max-content;

      .row {
        grid-template-columns: repeat(var(--columns), var(--cell-width));
      }
      .empty-column {
        display: none;
      }
    }
  }
  .hint {
    font-size: var(--text-2xs);
    color: var(--text-muted);
  }
</style>
