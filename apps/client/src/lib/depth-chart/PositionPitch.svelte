<!-- The depth chart (ADR 0029 §1): the formation's positions as PositionCards on
     the Pitch, one line per `PITCH` row, attack at the top. The pitch is one
     Tab stop with a roving tabindex: arrows move between cards by where they
     sit, Home and End go to the first and last, and Enter or a click selects
     a card (`aria-pressed`). Delete and Backspace do nothing, so the pitch has
     no destructive key. Each card shows the first choice and a badge of the
     worst finding there, or the available cover, and from 1200px its roles;
     under the name, the ratings, the age or nothing, as `show` asks. Every card is a drop target
     that places at #1, and a card with a first choice is a drag source (ADR
     0007 §2), for the page's drag to read. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import {
    Pitch,
    PitchLine,
    PositionCard,
    type PositionCardShow,
  } from '@thoross/fm-squad-planner-design-system'
  import { tick } from 'svelte'
  import type { Finding } from '#lib/depth-risk/depth-risk.ts'
  import { badgeLabel, worstOf } from '#lib/depth-risk/words.ts'
  import type { Registration } from '#lib/registration/registration.ts'
  import { tagsFor } from '#lib/registration/tags.ts'
  import { dragKey, dropKey } from './drop.ts'
  import { pitchMove, pitchOf } from './field.ts'
  import { cardId } from './grid.ts'
  import { chartOf } from './operations.ts'
  import { inPosition } from './place.ts'
  import { roleShort } from './role-short.ts'

  let {
    save,
    formationId,
    findings,
    selected,
    cursor = $bindable(null),
    registration = null,
    show = 'ability',
    onselect,
  }: {
    save: SaveBundle
    formationId: string
    /** The open tab's findings, by position, worst first. */
    findings: ReadonlyMap<string, readonly Finding[]>
    /** The selected position's id. */
    selected: string
    /** The roving card's position id; the selected card until focus moves. */
    cursor?: string | null
    /** The registration counter, for each player's tags; none without it. */
    registration?: Registration | null
    /** What each card shows under the name (FA 17). */
    show?: PositionCardShow
    onselect: (positionId: string) => void
  } = $props()

  const lines = $derived(pitchOf(save, formationId))
  const chart = $derived(chartOf(save, formationId))
  const players = $derived(new Map(save.players.map((p) => [p.id, p])))
  const positions = $derived(new Map(save.formation_positions.map((fp) => [fp.id, fp])))
  const tagsOf = $derived(tagsFor(save, registration))
  const name = (id: string) => players.get(id)!.name
  const roving = $derived(
    lines.flat().some((spot) => spot.positionId === cursor) ? cursor! : selected,
  )

  async function onkeydown(event: KeyboardEvent) {
    const to = pitchMove(lines, roving, event.key)
    if (to === null) {
      return
    }
    event.preventDefault()
    cursor = to
    await tick()
    document.getElementById(cardId(to))?.focus()
  }
</script>

<Pitch role="group" aria-label="Depth chart" {onkeydown}>
  {#each lines as line, l (l)}
    <PitchLine>
      {#each line as spot (spot.positionId)}
        {@const slots = inPosition(chart, spot.positionId)}
        {@const first = slots[0] === undefined ? undefined : players.get(slots[0].player_id)!}
        {@const here = findings.get(spot.positionId) ?? []}
        {@const position = positions.get(spot.positionId)!}
        {@const cover = slots.filter((s) => players.get(s.player_id)!.ownership !== 'loaned_out')}
        <PositionCard
          id={cardId(spot.positionId)}
          code={spot.code}
          band={spot.band}
          style={`grid-column: ${spot.track} / span 3`}
          severity={worstOf(here)}
          cover={cover.length}
          badgeLabel={badgeLabel(here, cover.length, name)}
          roles={[position.in_possession_role, position.out_of_possession_role]
            .filter((role) => role !== null)
            .map((role) => ({ short: roleShort(role), name: role }))}
          player={first && {
            name: first.name,
            nation: (first.nationality ?? undefined) as NationCode | undefined,
            tags: tagsOf(first.id),
            currentAbility: {
              kind: 'current_ability',
              stars: first.current_ability_stars,
              scale: first.current_ability_scale,
            },
            potential: {
              kind: 'potential_ability',
              floor: first.potential_floor,
              ceiling: first.potential_ceiling,
            },
            age: first.age,
          }}
          {show}
          selected={spot.positionId === selected}
          tabindex={spot.positionId === roving ? 0 : -1}
          data-drop={dropKey({ kind: 'slot', positionId: spot.positionId, rank: 1 })}
          data-drag={first
            ? dragKey({ kind: 'slot', positionId: spot.positionId, playerId: first.id })
            : undefined}
          class={[
            'data-[drop-over]:ring-2 data-[drop-over]:ring-primary',
            first && 'cursor-grab select-none',
          ]}
          onclick={() => {
            cursor = spot.positionId
            onselect(spot.positionId)
          }}
          onfocus={() => (cursor = spot.positionId)}
        />
      {/each}
    </PitchLine>
  {/each}
</Pitch>
