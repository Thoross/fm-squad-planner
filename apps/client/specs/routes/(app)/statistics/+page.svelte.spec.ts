import { page, userEvent } from 'vite-plus/test/browser'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { ENTITY_SCHEMAS, type Player, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/statistics/+page.svelte'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'
import { loaded } from '#specs/fixtures/loaded.ts'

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
    await render(Page)

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('Squad statistics')
  })

  it('counts the squad, and the loaned-out players apart from it', async () => {
    await render(Page)

    const summary = section('Summary')
    await expect.element(summary).toMatchTextContent('At the club 4')
    await expect.element(summary).toMatchTextContent('3 first team · 1 youth')
    await expect.element(summary).toMatchTextContent('On loan 1, counted')
    await expect.element(summary).toMatchTextContent('Loaned out 1, not counted')
  })

  it('says how many count toward the squad limit, as the registration row counts them', async () => {
    const bundle = withSquad(SQUAD)
    // Under-21s exempt: of the five, the unknown age and the loaned-out 31-year-old count.
    loaded({ ...bundle, seasons: [{ ...bundle.seasons[0]!, counts_u21: false }] }, activeSave)
    await render(Page)

    await expect.element(section('Summary')).toMatchTextContent('2 count toward the squad limit')
  })

  it('leaves out the squad-limit line with no active season', async () => {
    const bundle = withSquad(SQUAD)
    loaded({ ...bundle, clubs: [{ ...bundle.clubs[0]!, active_season_id: null }] }, activeSave)
    await render(Page)

    await expect.element(section('Summary')).toBeVisible()
    await expect.element(section('Summary')).not.toMatchTextContent('squad limit')
  })

  it('shows the current average as the figure and potential as a range, beside their stars', async () => {
    await render(Page)

    const summary = section('Summary')
    await expect.element(summary).toMatchTextContent('Current ability 3.3')
    // The stars' hidden text forms sit between the label and the range.
    const potential = summary.getByText('Potential').element().parentElement!
    expect(potential.querySelector('.rating-figure')?.textContent.trim()).toBe('3.2–4.3')
  })

  it('draws the ability averages as stars, with the exact figure as the name', async () => {
    await render(Page)

    const ability = section('Summary')
    const current = ability.getByRole('img', { name: 'avg 3.3 · 3 players' })
    await expect.element(current).toBeVisible()
    await expect
      .element(current)
      .toHaveAccessibleDescription('Average 3.3 of 5 stars over 3 first-team players')
    // Floors 3, 3.5 and 3; ceilings 4, 5 and 4.
    const potential = ability.getByRole('img', { name: 'avg 3.2–4.3 · 3 players' })
    await expect.element(potential).toBeVisible()
    await expect
      .element(potential)
      .toHaveAccessibleDescription(
        'Average potential 3.2 to 4.3 of 5 stars over 3 first-team players',
      )
    await expect
      .element(ability)
      .toMatchTextContent('Averaged across 3 first-team players. 1 youth player not included.')
  })

  it('shows the exact figure when a keyboard user reaches the stars', async () => {
    await render(Page)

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
    await render(Page)

    const ability = section('Summary')
    await expect.element(ability).toMatchTextContent('No first-team players to average.')
    await expect.element(ability).toMatchTextContent('2 youth players not included.')
    expect(ability.getByRole('img').elements()).toHaveLength(0)
  })

  it('profiles each age, split by scale, with the average and the unknowns', async () => {
    await render(Page)

    const age = section('Age profile')
    const summary = section('Summary')
    await expect.element(summary).toMatchTextContent('Average age 18.7')
    await expect.element(summary).toMatchTextContent('Age unknown for 1 player')
    expect(cells(row(age, '18'))).toEqual(['1', '1'])
    expect(cells(row(age, '19'))).toEqual(['0', '0'])
    expect(cells(row(age, '20'))).toEqual(['1', '0'])
  })

  it('writes the count above every age column with players', async () => {
    await render(Page)

    const totals = [...document.querySelectorAll('.histogram .column')].map(
      (column) => column.querySelector('.total')?.textContent ?? null,
    )
    expect(totals).toEqual(['2', null, '1'])
  })

  it('labels every age while they fit, and only the even ones past 20 columns', async () => {
    const labels = () =>
      [...document.querySelectorAll<HTMLElement>('.histogram .age')].map((age) => age.textContent)
    await render(Page)
    expect(labels()).toEqual(['18', '19', '20'])

    // Ages 16 to 40 make 25 columns.
    loaded(
      withSquad([
        [{ age: 16 }, []],
        [{ age: 40 }, []],
      ]),
      activeSave,
    )
    await vi.waitFor(() => expect(labels()).toHaveLength(25))
    expect(labels().slice(0, 3)).toEqual(['16', '', '18'])
  })

  it('updates as the squad changes', async () => {
    await render(Page)

    const age = section('Age profile')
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
    await render(Page)

    const summary = section('Summary')
    await expect.element(summary).toMatchTextContent('Average age Unknown')
    loaded(withSquad([[{ age: 20 }, []]]), activeSave)
    await expect.element(summary).not.toMatchTextContent('Age unknown')
    await expect.element(summary).toMatchTextContent('Every age known')
  })

  it('lists the nationalities with their flags, most first', async () => {
    await render(Page)

    const nations = section('Nationalities')
    const items = nations.getByRole('listitem')
    expect(items.elements().map((li) => li.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      'France 2',
      'Brazil 1',
    ])
    expect(items.nth(0).element().querySelector('[data-slot="flag"]')).not.toBeNull()
    await expect.element(nations).toMatchTextContent('Nationality unknown for 1 player.')

    loaded(withSquad([[{ nationality: 'FR' }, []]]), activeSave)
    await expect.element(nations).not.toMatchTextContent('Nationality unknown')
  })

  it("breaks playing time down in FM's order, zeros and unset included", async () => {
    await render(Page)

    const time = section('Playing time')
    const headers = time
      .getByRole('rowheader')
      .elements()
      .map((th) => th.textContent.trim())
    expect(headers.slice(0, 3)).toEqual([
      'Star Player',
      'Important Player',
      'Breakthrough Prospect',
    ])
    expect(headers).toContain('First-Choice Goalkeeper')
    expect(cells(row(time, 'Star Player'))).toEqual(['1'])
    expect(cells(row(time, 'Backup'))).toEqual(['0'])
    expect(cells(row(time, 'Unset'))).toEqual(['2'])
  })

  it('groups playing time by the players it fits, unset with any player', async () => {
    await render(Page)

    const time = section('Playing time')
    const table = (name: string) =>
      time.getByRole('table').filter({ has: page.getByRole('columnheader', { name }) })
    const rows = (name: string) =>
      table(name)
        .getByRole('rowheader')
        .elements()
        .map((th) => th.textContent.trim())
    expect(rows('Any player')).toEqual([
      'Star Player',
      'Important Player',
      'Breakthrough Prospect',
      'Future Prospect',
      'Youngster',
      'Emergency Backup',
      'Surplus to Requirements',
      'Unset',
    ])
    expect(rows('Goalkeepers only')).toEqual([
      'First-Choice Goalkeeper',
      'Cup Goalkeeper',
      'Backup',
    ])
    expect(rows('Outfield only')).toEqual([
      'Regular Starter',
      'Squad Player',
      'Impact Sub',
      'Fringe Player',
    ])
  })

  it('says so, rather than listing zeros, when nobody’s playing time is set', async () => {
    loaded(
      withSquad([
        [{}, []],
        [{}, []],
      ]),
      activeSave,
    )
    await render(Page)

    const time = section('Playing time')
    await expect
      .element(time.getByText(/^No playing time is set for any of the 2 players\./))
      .toBeVisible()
    expect(time.getByRole('table').query()).toBeNull()
  })

  it('shows coverage of every position group, marking the active formation’s', async () => {
    await render(Page)

    const coverage = section('Position coverage')
    expect(coverage.getByRole('rowheader').elements()).toHaveLength(10)
    // The players in words, the group's place in the formation, then the
    // natural and cover-only counts, youth in brackets.
    expect(cells(row(coverage, 'Goalkeeper'))).toEqual([
      '1 first team (1 natural), 0 youth (0 natural)',
      'In formation',
      '1',
      '0',
    ])
    expect(cells(row(coverage, 'Full-Back'))).toEqual([
      '1 first team (0 natural), 1 youth (1 natural)',
      '',
      '1 (1 Y)',
      '1',
    ])
    expect(cells(row(coverage, 'Striker'))[0]).toMatch(/^0\s*No players$/)
  })

  it('draws a pip per player: natural filled, cover-only as a ring', async () => {
    await render(Page)

    const pips = row(section('Position coverage'), 'Full-Back')
      .element()
      .querySelectorAll<HTMLElement>('.pip')
    expect([...pips].map((pip) => [pip.dataset.tone, pip.hasAttribute('data-natural')])).toEqual([
      ['gold', false],
      ['grey', true],
    ])
  })

  it('marks a group the formation uses but nobody covers', async () => {
    const bundle = withSquad(SQUAD)
    const formation = bundle.formations[0]!
    loaded(
      {
        ...bundle,
        formation_positions: [
          ...bundle.formation_positions,
          ENTITY_SCHEMAS.formation_position.parse({
            id: id(),
            formation_id: formation.id,
            slot_code: 'ST',
            position_group: 'Striker',
          }),
        ],
      },
      activeSave,
    )
    await render(Page)

    // The only striker is loaned out, so the group has no cover.
    expect(cells(row(section('Position coverage'), 'Striker'))[1]).toBe('✕ No cover')
  })

  it('marks a used group covered by youth players only', async () => {
    loaded(withSquad([[{ current_ability_scale: 'youth' }, ['GK']]]), activeSave)
    await render(Page)

    expect(cells(row(section('Position coverage'), 'Goalkeeper'))[1]).toBe('? Youth only')
  })

  it('says when there is no active formation, and judges no group', async () => {
    const bundle = withSquad(SQUAD)
    loaded(
      { ...bundle, clubs: bundle.clubs.map((club) => ({ ...club, active_formation_id: null })) },
      activeSave,
    )
    await render(Page)

    const coverage = section('Position coverage')
    await expect
      .element(coverage)
      .toMatchTextContent('No active formation, so no group is marked as in use.')
    expect(cells(row(coverage, 'Goalkeeper'))[1]).toBe('')
    expect(coverage.element().querySelectorAll('tr.unused')).toHaveLength(0)
  })

  it('offers import when the club has no players', async () => {
    loaded(withSquad([]), activeSave)
    await render(Page)

    await expect.element(page.getByText('No players to describe yet.')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Import a squad from FM' }))
      .toHaveAttribute('href', '/import')
  })

  it('shows nothing with no club', async () => {
    activeSave.current = null
    await render(Page)

    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(page.getByRole('region').elements()).toHaveLength(0)
  })
})
