/**
 * The canonical import format's promises (server ADR 0008), pinned.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fc from 'fast-check'
import { describe, expect, it } from 'vite-plus/test'
import {
  BASE_POSITIONS,
  NATIONS,
  PLAYING_TIME_CATEGORIES,
  SLOT_CODES,
  playingTimeCategoriesFor,
  playingTimeFits,
} from '../src/catalogue/index.js'
import { playerFieldsSchema } from '../src/entities.js'
import {
  CONTRACT_TYPES,
  CURRENT_ABILITY_SCALES,
  HIERARCHIES,
  HOMEGROWN_STATUSES,
  OWNERSHIPS,
  WAGE_PERIODS,
} from '../src/vocabularies.js'
import {
  CANONICAL_FIELDS,
  EXAMPLE_ROWS,
  FIELD_GUIDE,
  IMPORT_ONLY_FIELDS,
  IMPORT_FORMAT_DECIDED,
  canonicalRowSchema,
  fromCsv,
  fromJson,
  normaliseName,
  renderFormatDocument,
  toCsv,
  toJson,
  validateCanonicalRow,
  validateCanonicalRows,
  type CanonicalRow,
  type DecodeResult,
} from '../src/import-format/index.js'

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')

function decoded(result: DecodeResult): readonly unknown[] {
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.rows
}

function valid(rows: readonly unknown[]): CanonicalRow[] {
  const { accepted, rejected } = validateCanonicalRows(rows)
  expect(rejected).toEqual([])
  return accepted.map((item) => item.row)
}

describe('CSV and JSON are one format (§4)', () => {
  it('decodes one squad, written in both forms, to identical rows', () => {
    const fromBoth = [
      valid(decoded(fromCsv(fixture('import-squad.csv')))),
      valid(decoded(fromJson(fixture('import-squad.json')))),
    ]
    expect(fromBoth[0]).toHaveLength(3)
    expect(fromBoth[0]).toEqual(fromBoth[1])
  })

  it('round-trips any valid row through both forms', () => {
    const star = fc.integer({ min: 0, max: 10 }).map((n) => n / 2)
    const money = fc.integer({ min: 0, max: 10_000_000_00 }).map((n) => n / 100)
    const text = fc
      .string({ minLength: 1, maxLength: 20 })
      .filter((s) => s.trim() === s && s !== '')
    const date = fc
      .date({ min: new Date('2000-01-01'), max: new Date('2099-12-31'), noInvalidDate: true })
      .map((d) => d.toISOString().slice(0, 10))
    const pick = <T>(values: readonly T[]) => fc.constantFrom(...values)

    const row = fc
      .record(
        {
          name: text,
          positions: fc.uniqueArray(pick(SLOT_CODES), { minLength: 1, maxLength: 4 }),
          current_ability_stars: star,
          current_ability_scale: pick(CURRENT_ABILITY_SCALES),
          floor: star,
          rise: star,
          best_position: pick(BASE_POSITIONS),
          best_role: text,
          age: fc.integer({ min: 14, max: 50 }),
          nationality: pick(NATIONS.map((n) => n.code)),
          playing_time: pick(PLAYING_TIME_CATEGORIES),
          contract_expiry: date,
          contract_type: pick(CONTRACT_TYPES),
          ownership: pick(OWNERSHIPS),
          homegrown_status: pick(HOMEGROWN_STATUSES),
          counts_as_foreign: fc.boolean(),
          transfer: fc.tuple(money, money),
          wage: fc.tuple(money, pick(WAGE_PERIODS)),
          hierarchy: pick(HIERARCHIES),
          selected_slot: pick(SLOT_CODES),
        },
        {
          requiredKeys: [
            'name',
            'positions',
            'current_ability_stars',
            'current_ability_scale',
            'floor',
            'rise',
          ],
        },
      )
      .map(({ floor, rise, transfer, wage, ...rest }) => {
        const ceiling = Math.min(5, floor + rise)
        const out: Record<string, unknown> = {
          ...rest,
          // A first-team CA never exceeds potential (client ADR 0016 §8).
          current_ability_stars:
            rest.current_ability_scale === 'first_team'
              ? Math.min(rest.current_ability_stars, ceiling)
              : rest.current_ability_stars,
          potential_floor: floor,
          potential_ceiling: ceiling,
        }
        // A category fits the best position; a row without one isn't judged.
        const best = rest.best_position
        if (
          rest.playing_time !== undefined &&
          best !== undefined &&
          !playingTimeFits(rest.playing_time, best)
        ) {
          out['playing_time'] = playingTimeCategoriesFor(best)[0]
        }
        if (transfer !== undefined) {
          out['transfer_value_low'] = Math.min(...transfer)
          out['transfer_value_high'] = Math.max(...transfer)
        }
        if (wage !== undefined) {
          out['wage_amount'] = wage[0]
          out['wage_period'] = wage[1]
        }
        return out as CanonicalRow
      })

    fc.assert(
      fc.property(fc.array(row, { minLength: 1, maxLength: 5 }), (rows) => {
        expect(valid(rows)).toEqual(rows)
        expect(valid(decoded(fromCsv(toCsv(rows))))).toEqual(rows)
        expect(valid(decoded(fromJson(toJson(rows))))).toEqual(rows)
      }),
      { numRuns: 300 },
    )
  })
})

describe('the decoders fail only when the file cannot be read as rows', () => {
  it('reports the physical line of a quote error after a newline inside a cell', () => {
    expect(fromCsv('name\r\n"Alex\r\nSmith"x')).toEqual({
      ok: false,
      errors: [{ line: 3, message: 'A closing quote must end its cell.' }],
    })
  })

  it('reads a multiline cell without a trailing record separator', () => {
    expect(fromCsv('name\r\n"Alex\r\nSmith"')).toEqual({
      ok: true,
      rows: [{ name: 'Alex\r\nSmith' }],
    })
  })

  it('lists all unknown CSV columns in one error', () => {
    expect(fromCsv('name,wage_ammount,foreign\nAlex,1,true\n')).toEqual({
      ok: false,
      errors: [{ line: 1, message: 'Unknown columns: wage_ammount, foreign.' }],
    })
  })

  it('exports an empty list as the full header with no data rows', () => {
    const csv = toCsv([])
    expect(csv).toBe(`${CANONICAL_FIELDS.join(',')}\r\n`)
    expect(fromCsv(csv)).toEqual({ ok: true, rows: [] })
  })

  it.each([
    ['name\n"Alex"x\n', 'A closing quote must end its cell.', 2],
    ['name\nAl"ex\n', 'A quote can only open a cell.', 2],
    ['name\n"Alex', 'A quoted cell is never closed.', 2],
    ['\r\n\n', 'The file is empty.', null],
    ['name,age,name\nAlex,20,Sam\n', 'Column listed twice: name.', 1],
  ])('reports a malformed CSV file %j', (csv, message, line) => {
    expect(fromCsv(csv)).toEqual({ ok: false, errors: [{ message, line }] })
  })

  it('rejects an unknown CSV column, so a typo is never ignored', () => {
    const result = fromCsv('name,wage_ammount\nA,1\n')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors[0]?.message).toContain('wage_ammount')
  })

  it('rejects a CSV row with the wrong number of cells, naming its line', () => {
    const result = fromCsv('name,age\nA,20\nB\n')
    expect(result).toMatchObject({ ok: false, errors: [{ line: 3 }] })
  })

  it('rejects JSON that is not a bare array', () => {
    expect(fromJson('{"players": []}').ok).toBe(false)
    expect(fromJson('[').ok).toBe(false)
  })

  it('leaves FM display text for validation to reject against its row', () => {
    const rows = decoded(
      fromCsv(
        'name,positions,current_ability_stars,current_ability_scale,potential_floor,potential_ceiling,wage_amount,wage_period\nA,MC,3,first_team,3,3,£1.2M,per_week\n',
      ),
    )
    const result = validateCanonicalRow(rows[0], 0)
    expect(result.ok).toBe(false)
    expect(result.rejections[0]).toMatchObject({
      entity: 'player',
      label: 'A',
      index: 0,
      path: ['wage_amount'],
    })
  })
})

describe('validation (§3, §7, §8)', () => {
  it.each([null, 42, [], { name: ' ' }])('reports a malformed row without a label (%j)', (row) => {
    const result = validateCanonicalRow(row, 3)
    expect(result.ok).toBe(false)
    expect(result.rejections[0]).toMatchObject({
      entity: 'player',
      label: null,
      index: 3,
      rule: 'shape',
    })
  })

  const base = {
    name: 'A',
    positions: ['MC'],
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
  }

  it('rejects a row missing CA or PA, never defaulting it', () => {
    const { current_ability_stars: _, ...noCa } = base
    expect(validateCanonicalRow(noCa, 0).ok).toBe(false)
  })

  it('treats null, blank and absent as "not supplied", never as the default', () => {
    const result = validateCanonicalRow({ ...base, age: null, best_role: '  ', hierarchy: null }, 0)
    expect(result.ok && result.value).toEqual(base)
  })

  it('rejects fields a canonical row does not carry', () => {
    for (const field of ['id', 'club_id', 'version', 'notes', 'availability']) {
      expect(validateCanonicalRow({ ...base, [field]: 'x' }, 0).ok).toBe(false)
    }
  })

  it('checks positions, best position and nationality against the catalogue', () => {
    const rules = (row: object) => validateCanonicalRow(row, 0).rejections.map((r) => r.rule)
    expect(rules({ ...base, positions: ['SW'] })).toEqual(['slot_code_unknown'])
    expect(rules({ ...base, positions: ['MC', 'MC'] })).toEqual(['duplicate'])
    expect(rules({ ...base, positions: [] })).toEqual(['shape'])
    expect(rules({ ...base, nationality: 'GB' })).toEqual(['nation_unknown'])
    expect(rules({ ...base, best_position: 'D (C)' })).toEqual(['slot_code_unknown'])
    expect(rules({ ...base, best_position: 'DMC' })).toEqual(['slot_code_unknown'])
  })

  it('folds a side-slot best position into its base rather than rejecting it', () => {
    const fold = (best_position: string) => {
      const result = validateCanonicalRow({ ...base, best_position }, 0)
      return result.ok ? result.value.best_position : result.rejections.map((r) => r.rule)
    }
    expect(fold('DCR')).toBe('DC')
    expect(fold('DML')).toBe('DM')
    expect(fold('MCR')).toBe('MC')
    expect(fold('AMCL')).toBe('AMC')
    expect(fold('STR')).toBe('ST')
    expect(fold('WBL')).toBe('WBL')
    expect(fold('AMR')).toBe('AMR')
  })

  it("takes a selected slot that is a known code, in the row's positions or not", () => {
    const rules = (row: object) => validateCanonicalRow(row, 0).rejections.map((r) => r.rule)
    expect(rules({ ...base, selected_slot: 'GK' })).toEqual([])
    expect(rules({ ...base, selected_slot: 'SW' })).toEqual(['slot_code_unknown'])
    expect(rules({ ...base, selected_slot: 5 })).toEqual(['shape'])
    const blank = validateCanonicalRow({ ...base, selected_slot: '' }, 0)
    expect(blank.ok && blank.value).toEqual(base)
  })

  it('keeps counts_as_foreign as FM reports it, with false distinct from not supplied', () => {
    const value = (row: object) => {
      const result = validateCanonicalRow(row, 0)
      return result.ok ? result.value.counts_as_foreign : result.rejections.map((r) => r.rule)
    }
    expect(value({ ...base, counts_as_foreign: true })).toBe(true)
    expect(value({ ...base, counts_as_foreign: false })).toBe(false)
    expect(value({ ...base, counts_as_foreign: null })).toBeUndefined()
    expect(value({ ...base, counts_as_foreign: 'yes' })).toEqual(['shape'])
    // Unknown is `null` on the player, never `false` (client ADR 0021).
    expect(playerFieldsSchema.shape.counts_as_foreign.parse(undefined)).toBeNull()
  })

  it('decodes a CSV boolean in any case, as a spreadsheet saves it, and nothing else', () => {
    const cells = (cell: string) => {
      const [row] = decoded(fromCsv(`name,counts_as_foreign\nA,${cell}\n`))
      return (row as Record<string, unknown>)['counts_as_foreign']
    }
    expect(cells('true')).toBe(true)
    expect(cells('FALSE')).toBe(false)
    expect(cells(' True ')).toBe(true)
    expect(cells('')).toBeNull()
    expect(cells('yes')).toBe('yes')
    expect(cells('1')).toBe('1')
  })

  it('names selected_slot as an import-only column, not a player field', () => {
    expect(IMPORT_ONLY_FIELDS).toEqual(['selected_slot'])
    expect(Object.keys(playerFieldsSchema.shape)).not.toContain('selected_slot')
  })

  it('rejects a first-team CA above potential, and leaves a youth CA alone', () => {
    const result = validateCanonicalRow({ ...base, current_ability_stars: 4.5 }, 0)
    expect(result.rejections).toMatchObject([
      {
        rule: 'ca_above_potential',
        path: ['current_ability_stars'],
        label: 'A',
        message: "Current ability can't be higher than potential — 4.5★ against 4★.",
      },
    ])
    expect(validateCanonicalRow({ ...base, current_ability_stars: 4 }, 0).ok).toBe(true)
    expect(
      validateCanonicalRow(
        { ...base, current_ability_scale: 'youth', current_ability_stars: 4.5 },
        0,
      ).ok,
    ).toBe(true)
  })

  it('drops only the row whose CA is above potential', () => {
    const { accepted, rejected } = validateCanonicalRows([
      base,
      { ...base, name: 'B', current_ability_stars: 5 },
    ])
    expect(accepted.map((a) => a.index)).toEqual([0])
    expect(rejected[0]?.rejections.map((r) => r.rule)).toEqual(['ca_above_potential'])
  })

  it('needs a transfer value and a wage whole, or not at all', () => {
    expect(validateCanonicalRow({ ...base, transfer_value_low: 5 }, 0).ok).toBe(false)
    expect(validateCanonicalRow({ ...base, wage_amount: 5 }, 0).ok).toBe(false)
    expect(validateCanonicalRow({ ...base, wage_amount: 5, wage_period: 'per_week' }, 0).ok).toBe(
      true,
    )
  })

  it('keeps the valid rows when others are rejected', () => {
    const { accepted, rejected } = validateCanonicalRows([base, { name: 'B' }, base])
    expect(accepted.map((a) => a.index)).toEqual([0, 2])
    expect(rejected.map((r) => r.index)).toEqual([1])
    expect(rejected[0]?.rejections[0]?.label).toBe('B')
  })
})

describe('the matching key (§6)', () => {
  it('folds case, accents and whitespace', () => {
    expect(normaliseName('  José   GÓMEZ ')).toBe('jose gomez')
    expect(normaliseName('Martin Ødegaard')).toBe(normaliseName('martin odegaard'))
    expect(normaliseName('Jakub Błaszczykowski')).toBe('jakub blaszczykowski')
  })

  it('does not fold one name into a different one', () => {
    expect(normaliseName('Jon Smith')).not.toBe(normaliseName('John Smith'))
  })
})

describe('playing time on an import row', () => {
  const base = {
    name: 'A. Keeper',
    positions: ['GK'],
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
  }
  const rules = (overrides: object) => {
    const result = validateCanonicalRow({ ...base, ...overrides }, 0)
    return result.ok ? [] : result.rejections.map((r) => r.rule)
  }

  it("takes the code, not FM's label", () => {
    expect(rules({ best_position: 'GK', playing_time: 'cup_goalkeeper' })).toEqual([])
    expect(rules({ best_position: 'GK', playing_time: 'Cup Goalkeeper' })).toEqual(['shape'])
  })

  it("refuses a category that does not fit the row's best position", () => {
    expect(rules({ best_position: 'DC', playing_time: 'cup_goalkeeper' })).toEqual([
      'playing_time_not_for_position',
    ])
    expect(rules({ best_position: 'GK', playing_time: 'impact_sub' })).toEqual([
      'playing_time_not_for_position',
    ])
  })

  it('leaves a row with no best position to the merged player, which keeps the stored one', () => {
    expect(rules({ playing_time: 'cup_goalkeeper' })).toEqual([])
  })
})

describe('the format document', () => {
  it("documents exactly the schema's fields", () => {
    expect(Object.keys(FIELD_GUIDE).sort()).toEqual([...CANONICAL_FIELDS].sort())
    expect(Object.keys(canonicalRowSchema.shape).sort()).toEqual([...CANONICAL_FIELDS].sort())
  })

  it('shows examples that are valid rows', () => {
    expect(valid(EXAMPLE_ROWS)).toEqual(EXAMPLE_ROWS)
  })

  it('is committed as docs/import-format.md, up to date', () => {
    const path = fileURLToPath(new URL('../docs/import-format.md', import.meta.url))
    const rendered = renderFormatDocument()
    if (process.env['UPDATE_FORMAT_DOC'] === '1') writeFileSync(path, rendered)
    expect(readFileSync(path, 'utf8')).toBe(rendered)
  })

  it('says the subpath is decided', () => {
    expect(IMPORT_FORMAT_DECIDED).toBe(true)
  })
})
