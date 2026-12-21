<!-- The selected position's panel (ADR 0029 §3): its slot's code and name, the
     position's findings, then three stacked parts.
     - Roles: the position group's in- and out-of-possession roles, keyed
       `<group>::<name>` (ADR 0005 §3), and clearable.
     - Depth: one card per configured rank. A filled rank shows the player and
       Move up, Move down and Remove; an empty one says so. Removing a player
       moves the players below up and keeps them in the squad. − Rank works
       only while the last rank is empty, so it never pushes anyone off;
       + Rank stops at `MAX_DEPTH`.
     - Add a player: the squad's other natural players here, or the whole
       squad on request, each with Add as #N while a rank is empty. Create a
       player opens the add-player form with the position's slot code, and
       saving places the new player at the first empty rank, in one batch.
       With every rank filled, the player only joins the squad.
     On a phone the panel sits far below the pitch, so Back to the pitch
     returns focus to the position's card.
     The panel builds each action; the page writes it and announces it. After
     an action, focus moves to the control that carries on from it. -->
<script lang="ts">
  import type { FormationPosition, Player, SaveBundle } from '@thoross/fm-squad-planner-shared'
  import {
    inPossessionRolesOf,
    outOfPossessionRolesOf,
    type NationCode,
  } from '@thoross/fm-squad-planner-shared/catalogue'
  import {
    Flag,
    Select,
    SlotChip,
    Stars,
    type Rating,
  } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import { tick } from 'svelte'
  import type { Finding } from '#lib/depth-risk/depth-risk.ts'
  import { badgeLabel } from '#lib/depth-risk/words.ts'
  import type { Edit } from '#lib/save/write-queue.ts'
  import AddPlayerDialog from '#lib/players/AddPlayerDialog.svelte'
  import { squadOf, type PlayerWithPositions } from '#lib/players/squad.ts'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'
  import { formatPositions } from '#lib/positions/notation.ts'
  import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
  import type { Registration } from '#lib/registration/registration.ts'
  import { tagsFor } from '#lib/registration/tags.ts'
  import { GROUP_STYLE, SLOT_NAMES } from './field.ts'
  import { cardId } from './grid.ts'
  import {
    addAsNext,
    changeDepth,
    chartOf,
    reorder,
    roleKey,
    setRole,
    takeOutOfSlot,
    type ChartAction,
  } from './operations.ts'
  import { isNatural, seatsOf } from './pickers.ts'
  import { inPosition, MAX_DEPTH } from './place.ts'

  let {
    save,
    formationId,
    position,
    findings,
    registration = null,
    act,
    run,
  }: {
    save: SaveBundle
    formationId: string
    position: FormationPosition
    /** The position's findings, worst first. */
    findings: readonly Finding[]
    registration?: Registration | null
    /** Write a chart action and announce it. */
    act: (action: ChartAction) => EditResult
    /** Write a plain edit, such as a role. */
    run: (edits: readonly Edit[]) => void
  } = $props()

  let wholeSquad = $state(false)

  const id = $derived(position.id)
  const code = $derived(position.slot_code)
  const group = $derived(position.position_group)
  const depth = $derived(position.depth)
  const slots = $derived(inPosition(chartOf(save, formationId), id))
  const players = $derived(new Map(save.players.map((p) => [p.id, p])))
  const name = (playerId: string) => players.get(playerId)!.name
  const tagsOf = $derived(tagsFor(save, registration))
  const cover = $derived(
    slots.filter((s) => players.get(s.player_id)!.ownership !== 'loaned_out').length,
  )
  const status = $derived(
    findings.length === 0 ? `${cover} deep, no issues.` : badgeLabel(findings, cover, name),
  )
  const clubId = $derived(save.formations.find((f) => f.id === formationId)!.club_id)
  const members = $derived(new Map(squadOf(save, clubId).map((m) => [m.player.id, m])))
  /** Who Add a player offers: natural players first, then, on request, everyone else. */
  const candidates = $derived(
    [...members.values()]
      .filter((m) => !slots.some((s) => s.player_id === m.player.id))
      .map((m) => ({ ...m, natural: isNatural(m.positions, code) }))
      .filter((m) => wholeSquad || m.natural)
      .sort((a, b) => Number(b.natural) - Number(a.natural)),
  )
  const full = $derived(slots.length >= depth)
  /** The rank Add as fills: the first empty one. */
  const next = $derived(slots.length + 1)

  const keyOf = (roleName: string | null) => (roleName === null ? null : roleKey(group, roleName))
  const optionsOf = (names: readonly string[]) =>
    names.map((roleName) => ({ key: roleKey(group, roleName), label: roleName }))

  function where(playerId: string, natural: boolean) {
    const seats = seatsOf(save, formationId, playerId)
    return (
      formatPositions(members.get(playerId)!.positions) +
      (natural ? '' : ' (not natural here)') +
      (seats.length === 0 ? ' · not in this formation' : ` · ${seats.join(', ')}`)
    )
  }

  /**
   * Create a player and place them at the first empty rank, in one batch.
   * With none empty, as after Save and add another, they only join the squad.
   */
  function createHere({ player, positions }: PlayerWithPositions): EditResult {
    const created: Edit = { op: 'create', entity: 'player', row: player, positions }
    if (full) {
      return act({ edits: [created], announcement: `${player.name} added to the squad.` })
    }
    const placed = addAsNext(
      { ...save, players: [...save.players, player] },
      formationId,
      id,
      player.id,
    )
    return act({
      ...placed,
      edits: [created, ...placed.edits],
    })
  }

  /** Do the action, then focus the first of `ids` still there and enabled. */
  async function then(action: ChartAction, ...ids: string[]) {
    act(action)
    await tick()
    ids
      .map((each) => document.getElementById(each))
      .find((el) => el !== null && !el.hasAttribute('disabled'))
      ?.focus()
  }
</script>

{#snippet rating(short: string, value: Rating)}
  <span class="flex items-center gap-1.5">
    <span aria-hidden="true" class="w-5 text-2xs font-semibold text-muted-foreground">{short}</span>
    <Stars size="16" rating={value} />
  </span>
{/snippet}

{#snippet flagsAndTags(nation: NationCode | null | undefined, player: Player)}
  {#if nation}<Flag code={nation} />{/if}
  <RegistrationTags tags={tagsOf(player.id).slice(0, 2)} />
{/snippet}

<!-- Visible overflow: the Select lists open inside the card and would be clipped. -->
<Card.Root role="region" aria-labelledby="position-panel-title" class="overflow-visible">
  <Card.Header>
    <Card.Title id="position-panel-title">
      <h2 class="flex items-center gap-2.5 font-heading text-md font-semibold">
        <!-- The chip is for the eye: the heading reads the code once, from the sr-only text. -->
        <span aria-hidden="true" class="contents">
          <SlotChip {code} band={GROUP_STYLE[group].band} />
        </span>
        <span><span class="sr-only">{`${code} · `}</span>{`${SLOT_NAMES[code]}`}</span>
      </h2>
    </Card.Title>
    <Card.Description class="max-w-[75ch]">
      {`${status} Arrow keys move between positions on the pitch.`}
    </Card.Description>
    <!-- Phone only, as in Figma 60-2: there the panel is a long scroll below the pitch. -->
    <Button
      variant="outline"
      size="sm"
      class="justify-self-start sm:hidden"
      onclick={() => document.getElementById(cardId(id))?.focus()}
    >
      Back to the pitch
    </Button>
  </Card.Header>
  <!-- From 1200px Roles, Depth and the add list sit side by side, so no row stretches past its content. -->
  <Card.Content class="grid content-start gap-5 min-[1200px]:grid-cols-3">
    <section aria-labelledby="panel-roles" class="grid content-start gap-2">
      <h3 id="panel-roles" class="font-heading text-md font-semibold">Roles</h3>
      <div
        class="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-4 gap-y-3 rounded-xl border border-input bg-background px-3.5 py-3"
      >
        <Select
          id="in-possession-role"
          label="In possession"
          options={optionsOf(inPossessionRolesOf(group))}
          bind:value={
            () => keyOf(position.in_possession_role),
            (key) => run(setRole(save, id, 'in_possession_role', key))
          }
        />
        <Select
          id="out-of-possession-role"
          label="Out of possession"
          options={optionsOf(outOfPossessionRolesOf(group))}
          bind:value={
            () => keyOf(position.out_of_possession_role),
            (key) => run(setRole(save, id, 'out_of_possession_role', key))
          }
        />
      </div>
    </section>

    <section aria-labelledby="panel-depth" class="grid content-start gap-2">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 id="panel-depth" class="font-heading text-md font-semibold">Depth</h3>
        <span class="text-xs text-muted-foreground tabular-nums">{`Configured ${depth} deep`}</span>
        <span class="ml-auto flex gap-2">
          <Button
            id="panel-rank-less"
            variant="ghost"
            size="sm"
            disabled={depth <= 1 || full}
            aria-label={`− Rank at ${code}, now configured ${depth} deep`}
            onclick={() =>
              then(
                changeDepth(save, formationId, id, depth - 1),
                'panel-rank-less',
                'panel-rank-more',
              )}
          >
            − Rank
          </Button>
          <Button
            id="panel-rank-more"
            variant="ghost"
            size="sm"
            disabled={depth >= MAX_DEPTH}
            aria-label={`+ Rank at ${code}, now configured ${depth} deep`}
            onclick={() =>
              then(
                changeDepth(save, formationId, id, depth + 1),
                'panel-rank-more',
                'panel-rank-less',
              )}
          >
            + Rank
          </Button>
        </span>
      </div>
      <p class="text-xs text-muted-foreground">
        Removing a player keeps them in the squad. The players below move up.
      </p>
      <ol class="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
        {#each Array.from({ length: depth }, (_, i) => i + 1) as rank (rank)}
          {@const player = players.get(slots[rank - 1]?.player_id ?? '')}
          {@const role = rank === 1 ? 'First choice' : 'Backup'}
          {#if player}
            {@const last = rank === slots.length}
            {@const nation = members.get(player.id)?.nation}
            <li
              class="flex min-w-0 flex-col gap-1.5 rounded-xl border border-input bg-background px-3.5 py-3"
            >
              <span class="flex items-center gap-2">
                <span
                  class="rounded-sm border border-input bg-secondary px-1.5 text-xs font-bold tabular-nums"
                >
                  {`#${rank}`}
                </span>
                <span class="text-xs text-muted-foreground">{role}</span>
              </span>
              <span class="flex min-w-0 items-center gap-1.5">
                <span class="min-w-0 truncate text-md leading-[22px] font-semibold">
                  {`${player.name}`}
                </span>
                {@render flagsAndTags(nation, player)}
              </span>
              {@render rating('CA', {
                kind: 'current_ability',
                stars: player.current_ability_stars,
                scale: player.current_ability_scale,
              })}
              {@render rating('PA', {
                kind: 'potential_ability',
                floor: player.potential_floor,
                ceiling: player.potential_ceiling,
              })}
              <span class="flex flex-wrap items-center gap-2 border-t pt-2">
                <Button
                  id={`panel-${rank}-up`}
                  variant="ghost"
                  disabled={rank === 1}
                  aria-label={`Move up, ${player.name} to #${rank - 1}`}
                  onclick={() =>
                    then(
                      reorder(save, formationId, id, player.id, -1),
                      `panel-${rank - 1}-up`,
                      `panel-${rank - 1}-down`,
                    )}
                >
                  Move up
                </Button>
                <Button
                  id={`panel-${rank}-down`}
                  variant="ghost"
                  disabled={last}
                  aria-label={`Move down, ${player.name} to #${rank + 1}`}
                  onclick={() =>
                    then(
                      reorder(save, formationId, id, player.id, 1),
                      `panel-${rank + 1}-down`,
                      `panel-${rank + 1}-up`,
                    )}
                >
                  Move down
                </Button>
                <Button
                  id={`panel-${rank}-remove`}
                  variant="ghost"
                  class="ml-auto"
                  aria-label={`Remove ${player.name} from ${code}`}
                  onclick={() =>
                    then(
                      takeOutOfSlot(save, formationId, id, player.id),
                      `panel-${rank}-remove`,
                      `panel-${rank}-empty`,
                    )}
                >
                  Remove
                </Button>
              </span>
            </li>
          {:else}
            <li
              id={`panel-${rank}-empty`}
              tabindex="-1"
              class="flex min-w-0 flex-col gap-1.5 rounded-xl border border-dashed border-input bg-background px-3.5 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              <span class="flex items-center gap-2">
                <span
                  class="rounded-sm border border-dashed border-input px-1.5 text-xs font-bold tabular-nums"
                >
                  {`#${rank}`}
                </span>
                <span class="text-xs text-muted-foreground">{role}</span>
              </span>
              <span class="text-md leading-[22px] text-muted-foreground">Nobody assigned</span>
              <span class="text-xs text-muted-foreground">Add a player from the list below.</span>
            </li>
          {/if}
        {/each}
      </ol>
    </section>

    <section aria-labelledby="panel-add" class="grid content-start gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <h3 id="panel-add" class="font-heading text-md font-semibold">
          {wholeSquad ? 'Add from the squad' : `Also natural at ${code}`}
        </h3>
        <Button
          id="panel-scope"
          variant="ghost"
          size="sm"
          class="ml-auto"
          onclick={() => (wholeSquad = !wholeSquad)}
        >
          {wholeSquad ? 'Natural players only' : 'Show the whole squad'}
        </Button>
        <AddPlayerDialog
          squad={[...members.values()]}
          {clubId}
          variant="outline"
          label="Create a player…"
          positions={[code]}
          onsave={createHere}
        />
      </div>
      {#if full}
        <p class="text-sm text-muted-foreground">
          {depth < MAX_DEPTH
            ? 'Depth is full. Remove a player, or add a rank.'
            : 'Depth is full. Remove a player to add another.'}
        </p>
      {/if}
      {#if candidates.length === 0}
        <p class="text-sm text-muted-foreground">
          {wholeSquad
            ? `Everyone in the squad is already at ${code}.`
            : `Nobody else in the squad is natural at ${code}. Show the whole squad to add someone out of position.`}
        </p>
      {:else}
        <ul class="rounded-md border bg-background p-1">
          {#each candidates as { player, nation, natural } (player.id)}
            <li class="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 pr-1 pl-2">
              <span class="font-semibold">{`${player.name}`}</span>
              {@render flagsAndTags(nation, player)}
              <span class="text-xs text-muted-foreground">{where(player.id, natural)}</span>
              {#if !full}
                <Button
                  variant="outline"
                  class="ml-auto"
                  aria-label={`Add as #${next}, ${player.name} at ${code}`}
                  onclick={() =>
                    then(addAsNext(save, formationId, id, player.id), `panel-${next}-remove`)}
                >
                  {`Add as #${next}`}
                </Button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </Card.Content>
</Card.Root>
