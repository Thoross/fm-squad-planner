<!-- Where setup lands (ADR 0009 §7): the active club's squad, *Add a player*,
     the create form's add entry (ADR 0006), and *Sign a player*, its sign
     entry over the active season's buy list (ADR 0023 §6). A committed import
     lands here with its result notice (ADR 0014 §8).

     The table picks, the panel edits. Players are grouped by the band of
     their best position, with tabs for each band and the sell list, and a
     name filter. Each row shows the player's flag, registration tags (ADR
     0024 §3), positions in FM's notation (ADR 0015 §6), stars as FM draws
     them, their slots in the active formation, and Sell (ADR 0023 §2). The
     Current ability header sorts by it through the ratings module (ADR 0012
     §2): first team above youth, never interleaved, within each band.

     *Filters* opens a panel (a sheet on a phone) of position, ability,
     availability, registration, ownership, and depth and contract filters:
     each group narrows the list, picks within a group widen it. Each group in
     use shows as a chip above the list, and the tabs count what is shown. The
     filters are page state: they reset on leaving the screen and never enter
     the URL (FA 12).

     Picking a player opens their panel beside the table (below it on narrower
     screens): ratings, every depth slot they fill, *Counts as foreign*
     answered in place (ADR 0024 §4), Sell, and Edit and Delete. On a phone
     the table becomes cards and the panel a bottom sheet. -->
<script lang="ts">
  import type { Player } from '@thoross/fm-squad-planner-shared'
  import { nationOf, positionGroupOf } from '@thoross/fm-squad-planner-shared/catalogue'
  import { tick } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import { Button, buttonVariants } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import * as DropdownMenu from '@thoross/fm-squad-planner-design-system/ui/dropdown-menu'
  import * as Empty from '@thoross/fm-squad-planner-design-system/ui/empty'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import * as Popover from '@thoross/fm-squad-planner-design-system/ui/popover'
  import { Toggle } from '@thoross/fm-squad-planner-design-system/ui/toggle'
  import {
    CurrentAbilityField,
    currentAbilityText,
    displayedStars,
    FilterChip,
    Flag,
    PositionsGrid,
    PotentialField,
    potentialAbilityText,
    Select,
    Stars,
  } from '@thoross/fm-squad-planner-design-system'
  import { GROUP_STYLE, SHAPE_PATHS } from '#lib/depth-chart/field.ts'
  import AddPlayerDialog from '#lib/players/AddPlayerDialog.svelte'
  import DeletePlayerConfirm from '#lib/players/DeletePlayerConfirm.svelte'
  import EditPlayerDialog from '#lib/players/EditPlayerDialog.svelte'
  import {
    COUNTS_AS_FOREIGN_OPTIONS,
    COUNTS_AS_FOREIGN_STORED,
    type CountsAsForeign,
  } from '#lib/players/draft.ts'
  import { depthSlotsOf, squadOf, type OccupiedSlot, type SquadMember } from '#lib/players/squad.ts'
  import { BAND_LABELS, bandOf, groupByBand, type SquadBand } from '#lib/players/squad-groups.ts'
  import {
    activeFilters,
    AVAILABILITY_LABELS,
    depthLabel,
    matches,
    nobodyMatches,
    noFilters,
    OWNERSHIP_LABELS,
    REGISTRATION_LABELS,
    withoutGroup,
    type FilterContext,
  } from '#lib/players/squad-filters.ts'
  import { formatPositions } from '#lib/positions/notation.ts'
  import { byCurrentAbility } from '#lib/ratings/compare.ts'
  import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
  import { playerTags } from '#lib/registration/tags.ts'
  import { saleOf, toggleSell } from '#lib/transfers/plan.ts'
  import SignPlayerDialog from '#lib/transfers/SignPlayerDialog.svelte'
  import { takeNoticeOnArrival } from '#lib/shell/arrival.ts'

  /** Below 768px the table becomes cards and the panel a bottom sheet. */
  const phone = new MediaQuery('max-width: 767px')

  const doc = $derived(activeSave.current?.document ?? null)
  const club = $derived(activeSave.activeClub)
  const squad = $derived(doc && club ? squadOf(doc, club.id) : [])
  /** The registration counter, or `null` with no active season to measure against. */
  const counted = $derived(activeSave.registration)
  /** The squad screen always shows the active season, so Sell acts on its plan (ADR 0023 §2). */
  const season = $derived(activeSave.activeSeason)
  const formation = $derived(activeSave.activeFormation)
  /** The table's column count: the depth chart and Sell columns come and go. */
  const columns = $derived(5 + (formation ? 1 : 0) + (season ? 1 : 0))
  const selling = (player: Player): boolean =>
    season !== null && saleOf(doc!, season.id, player.id) !== null
  const sellCount = $derived(squad.filter((m) => selling(m.player)).length)

  let filters = $state(noFilters())
  let filtersOpen = $state(false)
  const filterContext: FilterContext = $derived({
    tagKinds: (member) => (counted ? playerTags(counted, member.player).map((t) => t.kind) : []),
    unassigned: (member) =>
      formation !== null &&
      !depthSlotsOf(doc!, member.player.id).some((s) => s.formationId === formation.id),
    seasonEnd: season?.end_date ?? null,
    seasonLabel: season?.label ?? null,
    formationName: formation?.name ?? null,
  })
  const chips = $derived(activeFilters(filters, filterContext))
  /** The squad through the filters, before the tab and the name. */
  const filtered = $derived(squad.filter((m) => matches(filters, m, filterContext)))

  type Tab = 'all' | Exclude<SquadBand, 'none'> | 'sell'
  const tabs = $derived<{ key: Tab; label: string; count: number }[]>([
    { key: 'all', label: 'All', count: filtered.length },
    ...(['keeper', 'defence', 'midfield', 'attack'] as const).map((band) => ({
      key: band,
      label: BAND_LABELS[band],
      count: filtered.filter((m) => bandOf(m) === band).length,
    })),
    ...(season
      ? [
          {
            key: 'sell' as const,
            label: 'Sell list',
            count: filtered.filter((m) => selling(m.player)).length,
          },
        ]
      : []),
  ])
  let tab: Tab = $state('all')
  let query = $state('')
  /** In the save's order, or by current ability. */
  let byAbility = $state(false)

  const inTab = (member: SquadMember): boolean =>
    tab === 'all' || (tab === 'sell' ? selling(member.player) : bandOf(member) === tab)
  const named = (member: SquadMember): boolean =>
    member.player.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const groups = $derived.by(() => {
    const shown = filtered.filter((m) => inTab(m) && named(m))
    return groupByBand(
      byAbility ? shown.sort((a, b) => byCurrentAbility(a.player, b.player)) : shown,
    )
  })

  /** The player whose panel is open. */
  let picked: string | null = $state(null)
  const pickedMember = $derived(squad.find((m) => m.player.id === picked) ?? null)
  const shownCount = $derived(groups.reduce((sum, group) => sum + group.members.length, 0))
  const showing = $derived(`Showing ${shownCount} of ${squad.length} players`)
  const pickedHidden = $derived(
    pickedMember !== null && !matches(filters, pickedMember, filterContext),
  )

  /** Add `value` to a filter group, or take it out. */
  function flip<T>(list: T[], value: T): void {
    const at = list.indexOf(value)
    if (at === -1) {
      list.push(value)
    } else {
      list.splice(at, 1)
    }
  }
  let sheetOpen = $state(false)
  let deleting = $state(false)
  /** The id of the player open in the editor. */
  let editing: string | null = $state(null)
  const edited = $derived(squad.find((member) => member.player.id === editing) ?? null)
  /** A committed import's result (ADR 0014 §8), until dismissed. */
  let importNotice: string | null = $state(takeNoticeOnArrival())

  function edit(member: SquadMember): void {
    sheetOpen = false
    editing = member.player.id
  }

  function sell(player: Player): void {
    activeSave.edit(toggleSell(doc!, season!.id, player.id))
  }

  const FOREIGN_KEY = new Map<boolean | null, CountsAsForeign>(
    Object.entries(COUNTS_AS_FOREIGN_STORED).map(([key, stored]) => [
      stored,
      key as CountsAsForeign,
    ]),
  )

  function answerForeign(player: Player, key: CountsAsForeign): void {
    const counts_as_foreign = COUNTS_AS_FOREIGN_STORED[key]
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...player, counts_as_foreign } }])
  }

  async function onTabKey(event: KeyboardEvent): Promise<void> {
    const at = tabs.findIndex((t) => t.key === tab)
    const to = {
      ArrowLeft: (at + tabs.length - 1) % tabs.length,
      ArrowRight: (at + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (to === undefined) {
      return
    }
    event.preventDefault()
    tab = tabs[to]!.key
    await tick()
    document.getElementById(`squad-tab-${tab}`)?.focus()
  }

  const bandColour = (band: SquadBand): string =>
    band === 'none' ? 'var(--border-strong)' : `var(--band-${band})`

  /** A slot's group style: the same shape and colour the pitch draws it in. */
  const slotStyle = (slot: OccupiedSlot) => GROUP_STYLE[positionGroupOf(slot.slotCode)!]

  /** A fixed potential, as drawn: no grey stars between floor and ceiling (glossary: Headroom). */
  const noHeadroom = (player: Player): boolean =>
    displayedStars(player.potential_floor) === displayedStars(player.potential_ceiling)

  const ageText = (player: Player): string =>
    player.age === null ? 'Age unknown' : `Age ${player.age}`

  /** What the panel says the player's foreign status does to the limits. */
  function registrationNote(player: Player): string {
    const exempt = playerTags(counted!, player).find((t) => t.kind === 'exempt')
    if (exempt) {
      return `${exempt.meaning}: takes no foreign place.`
    }
    return {
      yes: 'Uses a foreign place.',
      no: 'Doesn’t use a foreign place.',
      unknown: 'Unknown, so the foreign limit can’t be sure. Answer it to count them.',
    }[FOREIGN_KEY.get(player.counts_as_foreign)!]
  }
</script>

<svelte:head>
  <title>Squad · FM Squad Planner</title>
</svelte:head>

{#snippet flag(member: SquadMember)}
  {@const nation = member.nation && nationOf(member.nation)}
  {#if nation}
    <!-- Flag names its nation itself (design system 0.3.0). -->
    <Flag code={nation.code} />
  {/if}
{/snippet}

{#snippet bandMark(band: SquadBand)}
  <span
    aria-hidden="true"
    class="size-2.5 shrink-0 rounded-full"
    style:background={bandColour(band)}
  ></span>
{/snippet}

{#snippet slotChip(slot: OccupiedSlot)}
  {@const style = slotStyle(slot)}
  <span
    class="border-border-strong inline-flex items-center gap-1 rounded-sm border bg-secondary px-1.5 text-xs leading-4 font-semibold tabular-nums"
  >
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      class="size-2 shrink-0"
      style:color={`var(--band-${style.band})`}
    >
      <path d={SHAPE_PATHS[style.shape]} fill="currentColor" />
    </svg>
    {`#${slot.rank} ${slot.slotCode}`}
  </span>
{/snippet}

<!-- The player's slots in the active formation, for a row or a card. -->
{#snippet activeSlots(member: SquadMember)}
  {#if formation}
    {@const slots = depthSlotsOf(doc!, member.player.id).filter(
      (s) => s.formationId === formation.id,
    )}
    <span class="flex flex-wrap gap-1">
      {#each slots as slot (slot.id)}
        {@render slotChip(slot)}
      {:else}
        <span
          class="border-border-strong rounded-sm border px-1.5 text-xs leading-4 text-muted-foreground"
        >
          {`Unassigned in ${formation.name}`}
        </span>
      {/each}
    </span>
  {/if}
{/snippet}

{#snippet sellToggle(member: SquadMember, pressedText: string, idleText: string, label?: string)}
  {@const on = selling(member.player)}
  <Toggle
    variant="outline"
    size="sm"
    check
    pressed={on}
    aria-label={label}
    onPressedChange={() => sell(member.player)}
  >
    {on ? pressedText : idleText}
  </Toggle>
{/snippet}

<!-- The picked player, in the side panel or the phone's sheet. -->
{#snippet details(member: SquadMember)}
  {@const { player } = member}
  {@const slots = depthSlotsOf(doc!, player.id)}
  {@const formations = doc!.formations
    .filter((f) => f.club_id === player.club_id)
    .sort((a, b) => a.sort_order - b.sort_order)}
  <div class="flex flex-col gap-5">
    <div class="grid grid-cols-2 gap-3">
      <div class="flex flex-col gap-1.5">
        <h3 class="text-[13px] leading-4.5 font-medium text-muted-foreground">Current ability</h3>
        <Stars
          rating={{
            kind: 'current_ability',
            stars: player.current_ability_stars,
            scale: player.current_ability_scale,
          }}
          size="lg"
        />
        <span class="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
          {currentAbilityText(player.current_ability_stars, player.current_ability_scale)}
        </span>
      </div>
      <div class="flex flex-col gap-1.5">
        <h3 class="text-[13px] leading-4.5 font-medium text-muted-foreground">Potential</h3>
        <Stars
          rating={{
            kind: 'potential_ability',
            floor: player.potential_floor,
            ceiling: player.potential_ceiling,
          }}
          size="lg"
        />
        <span class="text-xs text-muted-foreground tabular-nums">
          <span aria-hidden="true">
            {potentialAbilityText(player.potential_floor, player.potential_ceiling)}
          </span>{noHeadroom(player) ? ': no headroom' : ''}
        </span>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <h3 class="text-[13px] leading-4.5 font-medium text-muted-foreground">Depth chart</h3>
      <ul class="flex flex-col gap-1.5">
        {#each slots as slot (slot.id)}
          <li class="flex items-center gap-2">
            <span class="w-14 text-xs text-muted-foreground">{slot.formationName}</span>
            {@render slotChip(slot)}
            <span class="text-[13px]">{slot.rank === 1 ? 'First choice' : 'Cover'}</span>
          </li>
        {:else}
          <li
            class="border-border-strong rounded-md border px-2 py-1.5 text-[13px] text-muted-foreground"
          >
            {formations.length === 0
              ? 'The club has no formation yet.'
              : `Unassigned in ${formations.map((f) => f.name).join(' and ')}.${member.positions.length > 0 ? ` Natural at ${formatPositions(member.positions)}.` : ''}`}
          </li>
        {/each}
      </ul>
      <a href={resolve('/(app)')} class="text-[13px] underline">Open in depth chart</a>
    </div>

    {#if counted}
      <div class="flex flex-col gap-2">
        <h3 class="text-[13px] leading-4.5 font-medium text-muted-foreground">Registration</h3>
        <Select
          id={`foreign-${player.id}`}
          label="Counts as foreign"
          options={COUNTS_AS_FOREIGN_OPTIONS}
          required
          bind:value={
            () => FOREIGN_KEY.get(player.counts_as_foreign)!,
            (key) => answerForeign(player, key as CountsAsForeign)
          }
        />
        <span class="text-xs text-muted-foreground">{registrationNote(player)}</span>
      </div>
    {/if}

    {#if season}
      <div class="flex flex-col gap-2">
        <h3 class="text-[13px] leading-4.5 font-medium text-muted-foreground">Transfer plan</h3>
        <div class="flex items-center gap-3">
          {@render sellToggle(member, 'On the sell list', 'Sell')}
          <span class="text-xs text-muted-foreground">
            {selling(player)
              ? `Listed in the ${season.label} transfer plan.`
              : `Adds them to the ${season.label} transfer plan.`}
          </span>
        </div>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet panelTitle(member: SquadMember)}
  <span class="inline-flex flex-wrap items-center gap-2">
    <span>{member.player.name}</span>
    {@render flag(member)}
    {#if counted}
      <span class="inline-flex gap-1 font-sans font-normal">
        <RegistrationTags tags={playerTags(counted, member.player)} />
      </span>
    {/if}
  </span>
{/snippet}

{#snippet panelSub(member: SquadMember)}
  {@const nation = member.nation && nationOf(member.nation)}
  <span class="tabular-nums">
    {[ageText(member.player), formatPositions(member.positions), nation?.name]
      .filter(Boolean)
      .join(' · ')}
  </span>
{/snippet}

{#snippet pickGroup(name: string, list: string[], options: [string, string][])}
  {@const id = `filter-${name.toLowerCase().replace(/\W+/g, '-')}`}
  <div role="group" aria-labelledby={id} class="flex flex-col gap-2">
    <h3 {id} class="text-[13px] leading-4.5 font-medium">{name}</h3>
    <div class="flex flex-wrap gap-2">
      {#each options as [value, label] (value)}
        <Toggle
          variant="outline"
          size="sm"
          check
          pressed={list.includes(value)}
          onPressedChange={() => flip(list, value)}
        >
          {label}
        </Toggle>
      {/each}
    </div>
  </div>
{/snippet}

<!-- The filter groups, in the desktop popover or the phone's sheet. -->
{#snippet noMatches()}
  <Empty.Root class="border border-border">
    <Empty.Header>
      <Empty.Title>No players match these filters</Empty.Title>
      <Empty.Description>
        {nobodyMatches(
          tab === 'all' ? 'the squad' : (tabs.find((t) => t.key === tab)?.label ?? 'this tab'),
          chips,
          query,
        )}
      </Empty.Description>
    </Empty.Header>
    <Empty.Content>
      <Button variant="outline" onclick={() => (filters = noFilters())}>Clear all filters</Button>
    </Empty.Content>
  </Empty.Root>
{/snippet}

{#snippet clearFilters()}
  <Button variant="ghost" size="sm" onclick={() => (filters = noFilters())}>Clear all</Button>
{/snippet}

{#snippet filterBody()}
  <div class="grid gap-5 md:grid-cols-2">
    <div class="flex flex-col gap-5">
      <div role="group" aria-labelledby="filter-positions" class="flex flex-col gap-2">
        <h3 id="filter-positions" class="text-[13px] leading-4.5 font-medium">Positions</h3>
        <span class="text-xs text-muted-foreground">Any of the picked positions.</span>
        <PositionsGrid
          label="Position"
          variant="base-positions"
          compact
          bind:value={filters.positions}
        />
      </div>
      <div role="group" aria-labelledby="filter-ability" class="flex flex-col gap-3">
        <h3 id="filter-ability" class="text-[13px] leading-4.5 font-medium">Ability, at least</h3>
        <CurrentAbilityField
          bind:stars={filters.currentAbility.stars}
          bind:scale={filters.currentAbility.scale}
        />
        <PotentialField
          bind:floor={filters.potential.floor}
          bind:ceiling={filters.potential.ceiling}
        />
      </div>
    </div>
    <div class="flex flex-col gap-5">
      {@render pickGroup('Availability', filters.availability, Object.entries(AVAILABILITY_LABELS))}
      {#if counted}
        {@render pickGroup(
          'Registration',
          filters.registration,
          Object.entries(REGISTRATION_LABELS),
        )}
      {/if}
      {@render pickGroup('Ownership', filters.ownership, Object.entries(OWNERSHIP_LABELS))}
      {#if formation || season}
        {@render pickGroup('Depth & contract', filters.depth, [
          ...(formation ? [['unassigned', depthLabel('unassigned', filterContext)]] : []),
          ...(season ? [['expiring', depthLabel('expiring', filterContext)]] : []),
        ] as [string, string][])}
      {/if}
    </div>
  </div>
  {#if phone.current}
    <Button class="w-full" onclick={() => (filtersOpen = false)}>
      {`Show ${shownCount} ${shownCount === 1 ? 'player' : 'players'}`}
    </Button>
  {:else}
    <div class="flex flex-wrap items-center gap-3 border-t border-border pt-3">
      <span class="text-xs text-muted-foreground">
        Each group narrows the list; picks within a group widen it.
      </span>
      <span class="grow"></span>
      <span class="text-xs text-muted-foreground tabular-nums">{showing}</span>
      <Button variant="outline" size="sm" onclick={() => (filtersOpen = false)}>Done</Button>
    </div>
  {/if}
{/snippet}

{#snippet filtersLabel()}
  {`Filters${chips.length > 0 ? ` · ${chips.length}` : ''}`}<ChevronDownIcon aria-hidden="true" />
{/snippet}

<div class="flex min-w-0 flex-col gap-3">
  <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
    <div class="flex items-baseline gap-3">
      <h1 class="text-xl font-semibold">Squad</h1>
      <span class="text-[13px] text-muted-foreground tabular-nums">
        {[
          `${squad.length} ${squad.length === 1 ? 'player' : 'players'}`,
          counted && !phone.current && `${counted.squad.count} registered`,
          sellCount > 0 && `${sellCount} on the sell list`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </div>
    <span class="grow"></span>
    {#if club}
      <div class="flex flex-wrap gap-2">
        <SignPlayerDialog clubId={club.id} />
        <AddPlayerDialog {squad} clubId={club.id} />
      </div>
    {/if}
  </div>

  {#if squad.length > 0}
    <div class="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-border">
      <!-- One Tab stop; ←/→/Home/End move between the tabs and select them. -->
      <div
        role="tablist"
        aria-label="Show"
        tabindex="-1"
        class="flex max-w-full [scrollbar-width:none] gap-1 overflow-x-auto md:flex-wrap"
        onkeydown={onTabKey}
      >
        {#each tabs as t (t.key)}
          <button
            type="button"
            role="tab"
            id={`squad-tab-${t.key}`}
            aria-selected={t.key === tab}
            aria-controls="squad-panel"
            tabindex={t.key === tab ? 0 : -1}
            class="-mb-px cursor-pointer rounded-t-md border-b-2 border-transparent px-3 py-3 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-(--surface) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-selected:border-(--accent) aria-selected:font-semibold aria-selected:text-foreground md:py-2"
            onclick={() => (tab = t.key)}
          >
            {`${t.label} `}<span class="font-medium text-muted-foreground tabular-nums">
              {`· ${t.count}`}
            </span>
          </button>
        {/each}
      </div>
      <span class="grow"></span>
      <div class="flex w-full gap-2 pb-2 md:w-auto">
        <div class="min-w-0 grow md:w-60">
          <Input
            type="search"
            placeholder="Find a player"
            aria-label="Find a player"
            bind:value={query}
          />
        </div>
        {#if phone.current}
          <Button variant="outline" onclick={() => (filtersOpen = true)}>
            {@render filtersLabel()}
          </Button>
        {:else}
          <Popover.Root bind:open={filtersOpen}>
            <Popover.Trigger class={buttonVariants({ variant: 'outline' })}>
              {@render filtersLabel()}
            </Popover.Trigger>
            <Popover.Content
              align="end"
              aria-label="Filters"
              class="w-[min(680px,calc(100vw-2rem))] gap-4 bg-(--raised) p-4"
            >
              <div class="flex items-center justify-between">
                <h2 class="font-heading text-lg font-semibold">Filters</h2>
                {@render clearFilters()}
              </div>
              {@render filterBody()}
            </Popover.Content>
          </Popover.Root>
        {/if}
      </div>
    </div>
    {#if chips.length > 0}
      <div class="flex flex-wrap items-center gap-2">
        {#each chips as chip (chip.group)}
          <FilterChip
            label={chip.label}
            onremove={() => (filters = withoutGroup(filters, chip.group))}
          />
        {/each}
        <Button variant="ghost" size="sm" onclick={() => (filters = noFilters())}>Clear all</Button>
        <span class="grow"></span>
        <span class="text-[13px] text-muted-foreground tabular-nums">{showing}</span>
      </div>
    {/if}
  {/if}
</div>

{#if importNotice}
  <Alert.Root role="status" class="mt-4">
    <Alert.Description>{`Imported: ${importNotice}.`}</Alert.Description>
    <Alert.Action>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Dismiss the import notice"
        onclick={() => (importNotice = null)}
      >
        ×
      </Button>
    </Alert.Action>
  </Alert.Root>
{/if}

{#if squad.length === 0}
  <Card.Root class="mt-4">
    <Card.Content>
      <Empty.Root>
        <Empty.Header>
          <Empty.Title>No players yet</Empty.Title>
          <Empty.Description>
            Bring your squad in from Football Manager to start planning. Positions, ability and
            nations come with it, and every player lands in the table here.
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <Button href={resolve('/(app)/import')}>Import a squad from FM…</Button>
        </Empty.Content>
      </Empty.Root>
    </Card.Content>
  </Card.Root>
{:else}
  <div class="mt-4 grid min-w-0 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_360px]">
    <div id="squad-panel" role="tabpanel" aria-labelledby={`squad-tab-${tab}`} class="min-w-0">
      {#if groups.length === 0 && chips.length > 0 && phone.current}
        <Card.Root>
          <Card.Content>{@render noMatches()}</Card.Content>
        </Card.Root>
      {:else if groups.length === 0 && chips.length === 0}
        <p class="rounded-xl border border-border bg-card px-4 py-6 text-muted-foreground">
          {tab === 'sell' && query.trim() === ''
            ? 'Nobody is on the sell list. Press Sell on a player to add them.'
            : `No player matches “${query.trim()}”.`}
        </p>
      {:else if phone.current}
        {#each groups as group (group.band)}
          <h2
            class="mt-4 mb-1.5 flex items-center gap-2 text-xs font-semibold tracking-[0.02em] first:mt-1"
          >
            {@render bandMark(group.band)}<span>{BAND_LABELS[group.band]}</span><span
              class="font-normal text-muted-foreground tabular-nums"
            >
              {group.members.length}
            </span>
          </h2>
          <ul class="overflow-hidden rounded-xl border border-border bg-card">
            {#each group.members as member (member.player.id)}
              {@const { player } = member}
              <li
                class={[
                  'relative flex flex-col gap-1 border-t border-border px-3 py-2.5 first:border-t-0',
                  player.id === picked && 'bg-selected',
                ]}
              >
                <div class="flex h-8 min-w-0 items-center gap-1.5">
                  <!-- The whole card opens the sheet; the menu sits above it. -->
                  <button
                    type="button"
                    class="cursor-pointer text-left text-[13px] font-semibold whitespace-nowrap after:absolute after:inset-0"
                    onclick={() => ((picked = player.id), (sheetOpen = true))}
                  >
                    {player.name}
                  </button>
                  {@render flag(member)}
                  {#if counted}
                    <RegistrationTags tags={playerTags(counted, player)} />
                  {/if}
                  <span class="grow"></span>
                  <div class="relative z-1">
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger
                        class={[buttonVariants({ variant: 'ghost', size: 'icon' }), '-my-1.5']}
                        aria-label={`Actions for ${player.name}`}
                      >
                        <span aria-hidden="true">…</span>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Content align="end">
                        <DropdownMenu.Item onSelect={() => edit(member)}>
                          Edit player…
                        </DropdownMenu.Item>
                        {#if season}
                          <DropdownMenu.Item onSelect={() => sell(player)}>
                            {selling(player) ? 'Remove from sell list' : 'Sell'}
                          </DropdownMenu.Item>
                        {/if}
                      </DropdownMenu.Content>
                    </DropdownMenu.Root>
                  </div>
                </div>
                <div class="text-[13px] text-muted-foreground tabular-nums">
                  {`${ageText(player)} · ${formatPositions(member.positions)}`}
                </div>
                <div class="flex items-center gap-1">
                  <span class="text-[10px] font-semibold text-muted-foreground" aria-hidden="true">
                    CA
                  </span>
                  <Stars
                    rating={{
                      kind: 'current_ability',
                      stars: player.current_ability_stars,
                      scale: player.current_ability_scale,
                    }}
                    size="sm"
                  />
                  <span class="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
                    {currentAbilityText(player.current_ability_stars, player.current_ability_scale)}
                  </span>
                  <span
                    class="ml-3 text-[10px] font-semibold text-muted-foreground"
                    aria-hidden="true"
                  >
                    PA
                  </span>
                  <Stars
                    rating={{
                      kind: 'potential_ability',
                      floor: player.potential_floor,
                      ceiling: player.potential_ceiling,
                    }}
                    size="sm"
                  />
                  <span class="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
                    {potentialAbilityText(player.potential_floor, player.potential_ceiling)}
                  </span>
                </div>
                {@render activeSlots(member)}
              </li>
            {/each}
          </ul>
        {/each}
      {:else}
        <div class="overflow-x-auto rounded-xl border border-border bg-card">
          <table class="w-full min-w-190 border-collapse text-[13px] leading-4.5">
            <thead>
              <tr class="bg-(--surface) text-left text-muted-foreground">
                <th scope="col" class="px-3 py-2 font-medium">Name</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Age</th>
                <th scope="col" class="px-3 py-2 font-medium">Positions</th>
                <th
                  scope="col"
                  class="px-2 py-1 font-medium"
                  aria-sort={byAbility ? 'descending' : undefined}
                >
                  <button
                    type="button"
                    class="cursor-pointer py-1 font-medium text-[inherit] hover:text-foreground"
                    onclick={() => (byAbility = !byAbility)}
                  >
                    Current ability<span aria-hidden="true">{byAbility ? ' ▾' : ''}</span>
                  </button>
                </th>
                <th scope="col" class="px-2 py-2 font-medium">Potential</th>
                {#if formation}
                  <th scope="col" class="px-3 py-2 font-medium">
                    {`Depth chart · ${formation.name}`}
                  </th>
                {/if}
                {#if season}
                  <th scope="col" class="px-3 py-2 text-right font-medium">Sell</th>
                {/if}
              </tr>
            </thead>
            {#each groups as group, g (group.band)}
              <tbody>
                <tr>
                  <th
                    scope="rowgroup"
                    colspan={columns}
                    class={['px-3 pt-3.5 pb-1.5 text-left', g > 0 && 'border-t border-border']}
                  >
                    <span class="inline-flex items-center gap-2 text-xs">
                      {@render bandMark(group.band)}
                      <span class="font-semibold tracking-[0.02em]">{BAND_LABELS[group.band]}</span>
                      <span class="font-normal text-muted-foreground tabular-nums">
                        {group.members.length}
                      </span>
                    </span>
                  </th>
                </tr>
                {#each group.members as member (member.player.id)}
                  {@const { player } = member}
                  {@const on = player.id === picked}
                  <tr
                    class={[
                      'border-t border-border',
                      on
                        ? 'bg-selected shadow-[inset_3px_0_0_var(--ring)]'
                        : 'hover:bg-(--surface)',
                    ]}
                  >
                    <!-- Named by the player alone: a screen reader repeats it in every cell. -->
                    <th
                      scope="row"
                      class="px-3 py-1.5 text-left font-normal"
                      aria-labelledby={`player-name-${player.id}`}
                    >
                      <span class="flex min-w-0 items-center gap-1.5">
                        <button
                          id={`player-name-${player.id}`}
                          type="button"
                          aria-pressed={on}
                          class="cursor-pointer text-left font-semibold whitespace-nowrap hover:underline"
                          onclick={() => (picked = player.id)}
                        >
                          {player.name}
                        </button>
                        {@render flag(member)}
                        {#if counted}
                          <RegistrationTags tags={playerTags(counted, player)} />
                        {/if}
                      </span>
                    </th>
                    <td class="px-2 py-1.5 text-right tabular-nums">{player.age ?? '?'}</td>
                    <td class="px-3 py-1.5 whitespace-nowrap">
                      {formatPositions(member.positions)}
                    </td>
                    <td class="px-2 py-1.5">
                      <Stars
                        rating={{
                          kind: 'current_ability',
                          stars: player.current_ability_stars,
                          scale: player.current_ability_scale,
                        }}
                        size="sm"
                      />
                    </td>
                    <td class="px-2 py-1.5">
                      <Stars
                        rating={{
                          kind: 'potential_ability',
                          floor: player.potential_floor,
                          ceiling: player.potential_ceiling,
                        }}
                        size="sm"
                      />
                    </td>
                    {#if formation}
                      <td class="px-3 py-1.5">{@render activeSlots(member)}</td>
                    {/if}
                    {#if season}
                      <td class="px-3 py-1.5 text-right">
                        {@render sellToggle(member, 'Sell', 'Sell', `Sell ${player.name}`)}
                      </td>
                    {/if}
                  </tr>
                {/each}
              </tbody>
            {/each}
            <!-- Nobody matches the filters: the header row stays, as in Figma. -->
            {#if groups.length === 0}
              <tbody>
                <tr>
                  <td colspan={columns} class="p-3">{@render noMatches()}</td>
                </tr>
              </tbody>
            {/if}
          </table>
        </div>
      {/if}
    </div>

    {#if !phone.current}
      <aside aria-label="Selected player" class="min-[1200px]:sticky min-[1200px]:top-4">
        {#if pickedMember && !pickedHidden}
          {#key pickedMember.player.id}
            <Card.Root>
              <Card.Header>
                <Card.Title>{@render panelTitle(pickedMember)}</Card.Title>
                <Card.Description>{@render panelSub(pickedMember)}</Card.Description>
              </Card.Header>
              <Card.Content>{@render details(pickedMember)}</Card.Content>
              <Card.Footer class="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onclick={() => edit(pickedMember)}>
                  Edit player…
                </Button>
                <span class="grow"></span>
                <Button variant="outline" size="sm" onclick={() => (deleting = true)}>
                  Delete…
                </Button>
              </Card.Footer>
            </Card.Root>
          {/key}
        {:else}
          <Card.Root>
            <Card.Content>
              <p class="text-[13px] text-muted-foreground">
                {pickedMember
                  ? `Pick a player to see them here. ${pickedMember.player.name} is hidden by the filters.`
                  : 'Pick a player to see their depth chart, registration and transfer plan.'}
              </p>
            </Card.Content>
          </Card.Root>
        {/if}
      </aside>
    {/if}
  </div>
{/if}

{#if phone.current}
  <Dialog.Root bind:open={filtersOpen}>
    <Dialog.Content
      class="top-auto bottom-0 left-0 max-h-[88vh] w-full max-w-none translate-x-0 translate-y-0 content-start overflow-y-auto rounded-b-none pb-[calc(1rem+env(safe-area-inset-bottom))] sm:max-w-none"
    >
      <Dialog.Header class="flex-row items-center justify-between pr-8">
        <Dialog.Title>Filters</Dialog.Title>
        {@render clearFilters()}
      </Dialog.Header>
      {@render filterBody()}
    </Dialog.Content>
  </Dialog.Root>
{/if}
{#if phone.current && pickedMember}
  <Dialog.Root bind:open={sheetOpen}>
    <Dialog.Content
      class="top-auto bottom-0 left-0 max-h-[88vh] w-full max-w-none translate-x-0 translate-y-0 content-start overflow-y-auto rounded-b-none sm:max-w-none"
    >
      <Dialog.Header>
        <Dialog.Title>{@render panelTitle(pickedMember)}</Dialog.Title>
        <Dialog.Description>{@render panelSub(pickedMember)}</Dialog.Description>
      </Dialog.Header>
      {@render details(pickedMember)}
      <Dialog.Footer class="pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <Button variant="outline" onclick={() => ((sheetOpen = false), (deleting = true))}>
          Delete…
        </Button>
        <Button variant="secondary" onclick={() => edit(pickedMember)}>Edit player…</Button>
      </Dialog.Footer>
    </Dialog.Content>
  </Dialog.Root>
{/if}

{#if pickedMember}
  <DeletePlayerConfirm member={pickedMember} bind:open={deleting} />
{/if}

{#if edited}
  {#key edited.player.id}
    <EditPlayerDialog member={edited} onclose={() => (editing = null)} />
  {/key}
{/if}
