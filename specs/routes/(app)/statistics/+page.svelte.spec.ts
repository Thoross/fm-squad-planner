import { page, userEvent } from 'vitest/browser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { ENTITY_SCHEMAS, type Player, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/statistics/+page.svelte'
import { id, newSave } from '../../../lib/storage/testing/fixtures'
import { loaded } from '../../../lib/shell/testing/loaded'

/** The fixture save's club with `players`, each with its own positions, and a 1-man formation. */
function withSquad(players: [Partial<Player>, string[]][]): SaveBundle {
  const save = newSave()
  const club = save.clubs[0]!
  const formationId = id()
  const rows = players.map(([fields, positions]) => ({
    player: ENTITY_SCHEMAS.player.parse({
      id: id(),
      club_id: club.id,
      name: 'A Player',
      age: 24,
      current_ability_stars: 3,
      current_ability_scale: 'first_team',
      potential_floor: 3,
      potential_ceiling: 4,
      ...fields,
    }),
    positions,
  }))
  return {
    ...save,
    clubs: [{ ...club, active_formation_id: formationId }],
    players: rows.map((row) => row.player),
    player_positions: rows.flatMap(({ player, positions }) =>
      positions.map((slot_code) => ({ player_id: player.id, slot_code })),
    ),
    formations: [ENTITY_SCHEMAS.formation.parse({ id: formationId, club_id: club.id, name: '1' })],
    formation_positions: [
      ENTITY_SCHEMAS.formation_position.parse({
        id: id(),
        formation_id: formationId,
        slot_code: 'GK',
        position_group: 'Goalkeeper',
      }),
    ],
  }
}

const SQUAD: [Partial<Player>, string[]][] = [
  [
    {
      age: 18,
      nationality: 'FR',
      best_position: 'GK',
      playing_time: 'star_player',
      current_ability_stars: 3,
      potential_floor: 3,
      potential_ceiling: 4,
    },
    ['GK'],
  ],
  [
    {
      age: 20,
      nationality: 'FR',
      best_position: 'DC',
      ownership: 'on_loan',
      current_ability_stars: 4,
      potential_floor: 3.5,
      potential_ceiling: 5,
    },
    ['DC', 'DR'],
  ],
  [
    {
      age: 18,
      nationality: 'BR',
      current_ability_scale: 'youth',
      playing_time: 'youngster',
      best_position: 'DR',
    },
    ['DR'],
  ],
  [{ age: null, nationality: null, ownership: 'owned' }, []],
  [{ age: 31, nationality: 'AR', ownership: 'loaned_out' }, ['ST']],
]

const section = (name: string) => page.getByRole('region', { name })
const row = (table: ReturnType<typeof section>, header: string) =>
  table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: header, exact: true }) })
const cells = (r: ReturnType<typeof row>) =>
  r
    .getByRole('cell')
    .elements()
    .map((cell) => cell.textContent.trim())

beforeEach(() => {
  loaded(withSquad(SQUAD), activeSave)
})

describe('the statistics screen', () => {
  it('names the screen', async () => {
    render(Page)

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('Squad statistics')
  })

  it('counts the squad, and the loaned-out players apart from it', async () => {
    render(Page)

    const headcount = section('Headcount')
    await expect.element(headcount).toMatchTextContent('Players 4')
    await expect.element(headcount).toMatchTextContent('First team 3')
    await expect.element(headcount).toMatchTextContent('Youth 1')
    await expect.element(headcount).toMatchTextContent('On loan 1')
    await expect.element(headcount).toMatchTextContent('Loaned out 1')
  })

  it('draws the ability averages as stars, with the exact figure as the name', async () => {
    render(Page)

    const ability = section('Ability')
    const current = ability.getByRole('img', { name: 'avg 3.3 · 3 players' })
    await expect.element(current).toBeVisible()
    await expect
      .element(current)
      .toHaveAccessibleDescription('Average 3.3 of 5 stars over 3 first-team players')
    // Floors 3, 3.5 and 3; ceilings 4, 5 and 4.
    await expect.element(ability.getByRole('img', { name: 'avg 3.2 · 3 players' })).toBeVisible()
    await expect.element(ability.getByRole('img', { name: 'avg 4.3 · 3 players' })).toBeVisible()
    await expect.element(ability).toMatchTextContent('1 youth player, not averaged')
  })

  it('shows the exact figure when a keyboard user reaches the stars', async () => {
    render(Page)

    // The test page starts without focus, so Tab would go nowhere.
    await userEvent.click(document.body, { position: { x: 1, y: 1 } })
    await userEvent.tab()

    await expect.element(page.getByRole('img', { name: 'avg 3.3 · 3 players' })).toHaveFocus()
    await expect.element(page.getByText('avg 3.3 · 3 players')).toBeVisible()
  })

  it('says there is nothing to average with no first-team players', async () => {
    loaded(
      withSquad([
        [{ current_ability_scale: 'youth' }, []],
        [{ current_ability_scale: 'youth' }, []],
      ]),
      activeSave,
    )
    render(Page)

    const ability = section('Ability')
    await expect.element(ability).toMatchTextContent('No first-team players to average.')
    await expect.element(ability).toMatchTextContent('2 youth players, not averaged')
    expect(ability.getByRole('img').elements()).toHaveLength(0)
  })

  it('profiles each age, split by scale, with the average and the unknowns', async () => {
    render(Page)

    const age = section('Age')
    await expect.element(age).toMatchTextContent('Average age 18.7')
    await expect.element(age).toMatchTextContent('Age unknown 1')
    expect(cells(row(age, '18'))).toEqual(['1', '1'])
    expect(cells(row(age, '19'))).toEqual(['0', '0'])
    expect(cells(row(age, '20'))).toEqual(['1', '0'])
  })

  it('updates as the squad changes', async () => {
    render(Page)

    const age = section('Age')
    await expect.element(row(age, '18')).toBeVisible()
    loaded(
      withSquad([
        [{ age: 18 }, []],
        [{ age: 18 }, []],
      ]),
      activeSave,
    )
    await vi.waitFor(() => expect(cells(row(age, '18'))).toEqual(['2', '0']))
  })

  it('leaves out the average and the unknown count when there is nothing to show', async () => {
    loaded(withSquad([[{ age: null }, []]]), activeSave)
    render(Page)

    const age = section('Age')
    await expect.element(age).toMatchTextContent('Average age Unknown')
    loaded(withSquad([[{ age: 20 }, []]]), activeSave)
    await expect.element(age).not.toMatchTextContent('Age unknown')
  })

  it('lists the nationalities with their flags, most first', async () => {
    render(Page)

    const nations = section('Nationalities')
    const items = nations.getByRole('listitem')
    expect(items.elements().map((li) => li.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      'France 2',
      'Brazil 1',
    ])
    expect(items.nth(0).element().querySelector('[data-slot="flag"]')).not.toBeNull()
    await expect.element(nations).toMatchTextContent('Nationality unknown 1')

    loaded(withSquad([[{ nationality: 'FR' }, []]]), activeSave)
    await expect.element(nations).not.toMatchTextContent('Nationality unknown')
  })

  it("breaks playing time down in FM's order, zeros and unset included", async () => {
    render(Page)

    const time = section('Playing time')
    const headers = time
      .getByRole('rowheader')
      .elements()
      .map((th) => th.textContent.trim())
    expect(headers.slice(0, 3)).toEqual([
      'Star Player',
      'Important Player',
      'First-Choice Goalkeeper',
    ])
    expect(headers.at(-1)).toBe('Unset')
    expect(cells(row(time, 'Star Player'))).toEqual(['1'])
    expect(cells(row(time, 'Backup'))).toEqual(['0'])
    expect(cells(row(time, 'Unset'))).toEqual(['2'])
  })

  it('shows coverage of every position group, marking the active formation’s', async () => {
    render(Page)

    const coverage = section('Position coverage')
    expect(coverage.getByRole('rowheader').elements()).toHaveLength(10)
    // Covering first team, youth; natural first team, youth; in the formation.
    expect(cells(row(coverage, 'Goalkeeper'))).toEqual(['1', '0', '1', '0', 'In formation'])
    expect(cells(row(coverage, 'Full-Back'))).toEqual(['1', '1', '0', '1', ''])
    expect(cells(row(coverage, 'Striker'))).toEqual(['0', '0', '0', '0', ''])
  })

  it('offers import when the club has no players', async () => {
    loaded(withSquad([]), activeSave)
    render(Page)

    await expect.element(page.getByText('No players to describe yet.')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Import a squad from FM' }))
      .toHaveAttribute('href', '/import')
  })

  it('shows nothing with no club', async () => {
    activeSave.current = null
    render(Page)

    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(page.getByRole('region').elements()).toHaveLength(0)
  })
})
