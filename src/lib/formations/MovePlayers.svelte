<!-- Change shape's Move players step (ADR 0019 §8): one row per removed code
     that has players, `MCL (Xhaka, Jorginho) → [select]`. The one select offers
     the added codes and *Nobody*; each added code takes one removed code, so a
     code another row has is greyed out here. -->
<script lang="ts">
  import { positionGroupOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import Select from '#lib/design-system/Select.svelte'
  import type { SelectOption } from '#lib/design-system/select-filter.ts'
  import type { Displaced } from './change-shape.ts'

  /** The *Nobody* option's key: the players stay in the squad. */
  const NOBODY = 'nobody'

  let {
    displaced,
    added,
    moves = $bindable(),
  }: {
    displaced: readonly Displaced[]
    added: readonly SlotCode[]
    /** Each displaced code's pick: an added code, or `null` for Nobody. */
    moves: Record<string, SlotCode | null>
  } = $props()

  function optionsFor(code: SlotCode): SelectOption[] {
    const takenBy = new Map(
      Object.entries(moves).flatMap(([from, to]) =>
        from === code || to === null ? [] : [[to, from]],
      ),
    )
    return [
      ...added.map((to): SelectOption => {
        const by = takenBy.get(to)
        return {
          key: to,
          label: to,
          detail: by === undefined ? positionGroupOf(to) : `taken by ${by}`,
          disabled: by !== undefined,
        }
      }),
      { key: NOBODY, label: 'Nobody: they stay in the squad' },
    ]
  }
</script>

<ul class="grid gap-3">
  {#each displaced as { code, names } (code)}
    <li>
      <Select
        id={`move-${code}`}
        label={`${code} (${names.join(', ')})`}
        options={optionsFor(code)}
        required
        bind:value={
          () => moves[code] ?? NOBODY,
          (to) => (moves[code] = to === NOBODY ? null : (to as SlotCode))
        }
      />
    </li>
  {/each}
</ul>
