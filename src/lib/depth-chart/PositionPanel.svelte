<!-- The selected position's panel (ADR 0029 §3): its slot, name and status,
     then three columns.
     - Depth: one Select per configured rank (ADR 0005), #1 First choice and
       the rest Cover, each with the player's current ability. Picking a
       player places them at that rank; clearing a Select takes that player
       out, and the players below move up. + Add #N adds a rank, hidden at
       `MAX_DEPTH`. Remove #N, on the last row only, lowers the depth, and a
       player there falls off the bottom, still in the squad.
     - Roles: the position group's in- and out-of-possession roles, keyed
       `<group>::<name>` (ADR 0005 §3), and clearable.
     - Also natural at <slot>: the squad's other natural players here, each
       with Add as #N, which fills the first empty rank or adds one, so it
       never pushes anyone off.
     The panel builds each action; the page writes it and announces it. -->
<script lang="ts">
  import type { FormationPosition, SaveBundle } from '@thoross/fm-squad-planner-shared'
  import {
    inPossessionRolesOf,
    outOfPossessionRolesOf,
  } from '@thoross/fm-squad-planner-shared/catalogue'
  import {
    DepthBadge,
    Flag,
    Select,
    SlotChip,
    Stars,
  } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import type { Finding } from '#lib/depth-risk/depth-risk.ts'
  import { badgeLabel, worstOf } from '#lib/depth-risk/words.ts'
  import type { Edit } from '#lib/save/write-queue.ts'
  import { squadOf } from '#lib/players/squad.ts'
  import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
  import type { Registration } from '#lib/registration/registration.ts'
  import { tagsFor } from '#lib/registration/tags.ts'
  import { GROUP_STYLE } from './field.ts'
  import {
    addAsNext,
    changeDepth,
    chartOf,
    place,
    roleKey,
    setRole,
    takeOutOfSlot,
    type ChartAction,
  } from './operations.ts'
  import { isNatural, playerOptions } from './pickers.ts'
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
    act: (action: ChartAction) => void
    /** Write a plain edit, such as a role. */
    run: (edits: readonly Edit[]) => void
  } = $props()

  const id = $derived(position.id)
  const code = $derived(position.slot_code)
  const group = $derived(position.position_group)
  const slots = $derived(inPosition(chartOf(save, formationId), id))
  const players = $derived(new Map(save.players.map((p) => [p.id, p])))
  const name = (playerId: string) => players.get(playerId)!.name
  const options = $derived(playerOptions(save, formationId, id))
  const tagsOf = $derived(tagsFor(save, registration))
  const cover = $derived(
    slots.filter((s) => players.get(s.player_id)!.ownership !== 'loaned_out').length,
  )
  const clubId = $derived(save.formations.find((f) => f.id === formationId)!.club_id)
  const alsoNatural = $derived(
    squadOf(save, clubId).filter(
      (member) =>
        isNatural(member.positions, code) && !slots.some((s) => s.player_id === member.player.id),
    ),
  )
  /** The rank Add as fills: the first empty one, or a new one. */
  const next = $derived(slots.length + 1)

  const keyOf = (roleName: string | null) => (roleName === null ? null : roleKey(group, roleName))
  const optionsOf = (names: readonly string[]) =>
    names.map((roleName) => ({ key: roleKey(group, roleName), label: roleName }))

  /** A pick places; a clear (only offered on a filled rank) takes that player out. */
  function pick(rank: number, playerId: string | null) {
    act(
      playerId === null
        ? takeOutOfSlot(save, formationId, id, slots[rank - 1].player_id)
        : place(save, formationId, id, playerId, rank),
    )
  }
</script>

<Card.Root role="region" aria-labelledby="position-panel-title">
  <Card.Header class="flex flex-wrap items-center gap-2">
    <SlotChip {code} band={GROUP_STYLE[group].band} />
    <Card.Title id="position-panel-title"><h2>{`${code} · ${group}`}</h2></Card.Title>
    <DepthBadge severity={worstOf(findings)} {cover} label={badgeLabel(findings, cover, name)} />
    <span class="text-muted-foreground">
      {findings.length === 0
        ? `${cover} deep, no issues`
        : findings.length === 1
          ? '1 finding'
          : `${findings.length} findings`}
    </span>
  </Card.Header>
  <Card.Content class="grid gap-6 md:grid-cols-3">
    <section aria-labelledby="panel-depth" class="grid content-start gap-3">
      <h3 id="panel-depth" class="font-semibold">Depth</h3>
      {#each Array.from({ length: position.depth }, (_, i) => i + 1) as rank (rank)}
        {@const player = players.get(slots[rank - 1]?.player_id ?? '')}
        <div class="flex items-end gap-2">
          <div class="min-w-0 flex-1">
            <Select
              id={`panel-rank-${rank}`}
              label={`#${rank} ${rank === 1 ? 'First choice' : 'Cover'}`}
              {options}
              bind:value={() => slots[rank - 1]?.player_id ?? null, (key) => pick(rank, key)}
            />
          </div>
          {#if player}
            <span class="pb-2">
              <Stars
                size="16"
                rating={{
                  kind: 'current_ability',
                  stars: player.current_ability_stars,
                  scale: player.current_ability_scale,
                }}
              />
            </span>
          {/if}
          {#if rank === position.depth && rank > 1}
            <Button
              variant="ghost"
              size="sm"
              onclick={() => act(changeDepth(save, formationId, id, rank - 1))}
            >
              {`Remove #${rank}`}
            </Button>
          {/if}
        </div>
      {/each}
      {#if position.depth < MAX_DEPTH}
        <Button
          variant="outline"
          size="sm"
          class="justify-self-start"
          onclick={() => act(changeDepth(save, formationId, id, position.depth + 1))}
        >
          {`+ Add #${position.depth + 1}`}
        </Button>
      {/if}
    </section>
    <section aria-labelledby="panel-roles" class="grid content-start gap-3">
      <h3 id="panel-roles" class="font-semibold">Roles</h3>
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
    </section>
    <section aria-labelledby="panel-natural" class="grid content-start gap-3">
      <h3 id="panel-natural" class="font-semibold">{`Also natural at ${code}`}</h3>
      {#if alsoNatural.length === 0}
        <p class="text-muted-foreground">{`Nobody else plays ${code} naturally.`}</p>
      {:else}
        <ul class="grid gap-1.5">
          {#each alsoNatural as { player, nation } (player.id)}
            <li class="flex items-center gap-1.5">
              <span class="min-w-0 truncate">{`${player.name}`}</span>
              {#if nation}<Flag code={nation} />{/if}
              <RegistrationTags tags={tagsOf(player.id)} />
              {#if next <= MAX_DEPTH}
                <Button
                  variant="outline"
                  size="sm"
                  class="ml-auto"
                  aria-label={`Add ${player.name} as #${next}`}
                  onclick={() => act(addAsNext(save, formationId, id, player.id))}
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
