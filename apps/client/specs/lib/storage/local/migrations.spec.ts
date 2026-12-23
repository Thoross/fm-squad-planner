// The migration chain as a pure module (ADR 0003 §3, ADR 0020 §5): the frozen
// fixture for every stored version, and the property that any valid document
// at any supported version migrates deterministically to one the latest
// validators accept.
import { describe, expect, it } from 'vite-plus/test'
import fc from 'fast-check'
import {
  CURRENT_ABILITY_SCALES,
  GAME_LABELS,
  SAVE_TYPES,
  isStorageError,
  validateSave,
  type Save,
} from '@thoross/fm-squad-planner-shared'
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  migrate,
  runSteps,
  type MigrationChain,
} from '#lib/storage/local/migrations.ts'
import schemaV1 from './fixtures/schema-v1.json'
import schemaV2 from './fixtures/schema-v2.json'
import schemaV3 from './fixtures/schema-v3.json'

/**
 * One frozen document per stored version. A fixture is never edited: a later
 * change that breaks an earlier step fails here. Add one with every bump.
 */
const FROZEN: Record<number, unknown> = { 1: schemaV1, 2: schemaV2, 3: schemaV3 }

describe('the frozen fixtures', () => {
  it('has a fixture for every schema version up to the current one', () => {
    for (let version = 1; version <= CURRENT_SCHEMA_VERSION; version++) {
      expect(FROZEN[version], `fixture for schema_version ${version}`).toMatchObject({
        schema_version: version,
      })
    }
  })

  it.each(Object.entries(FROZEN))(
    'migrates the schema_version %s fixture to a valid current document',
    (_, fixture) => {
      const { stored } = migrate(structuredClone(fixture))

      expect(stored.schema_version).toBe(CURRENT_SCHEMA_VERSION)
      expect(validateSave(stored.document).ok).toBe(true)
      expect(stored.document.save.manager_name).toBe('Frozen Fixture')
      expect(stored.document.players).toHaveLength(3)
    },
  )
})

describe('the step from schema_version 1 to 2', () => {
  it('gives every target no expected wage, and keeps the rest (client ADR 0030 §1)', () => {
    const { stored } = migrate(structuredClone(schemaV1))
    const before = schemaV1.document.transfer_plan_targets
    expect(stored.document.transfer_plan_targets).toEqual(
      before.map((t) => ({ ...t, expected_wage_amount: null, expected_wage_period: null })),
    )
  })
  it('gives a document with no targets an empty list, since an import runs it before validating', () => {
    const doc: { document: { transfer_plan_targets?: unknown } } = structuredClone(schemaV1)
    delete doc.document.transfer_plan_targets
    const migrated = runSteps(doc, 1) as typeof schemaV2
    expect(migrated.document.transfer_plan_targets).toEqual([])
  })
})

describe('the step from schema_version 2 to 3 (client ADR 0031 §§3, 4)', () => {
  it('names the save after its manager, and keeps the rest', () => {
    const { stored } = migrate(structuredClone(schemaV2))
    const { document } = schemaV2
    expect(stored.document).toEqual({
      ...document,
      save: { ...document.save, name: 'Frozen Fixture' },
    })
  })

  it('takes the edit time from the newest row', () => {
    const doc = structuredClone(schemaV2)
    doc.document.players[1].updated_at = '2026-12-01T09:00:00.000Z'
    expect(migrate(doc).stored.edited_at).toBe('2026-12-01T09:00:00.000Z')
  })

  it('gives no edit time to rows without one, as in an imported file', () => {
    const doc = { schema_version: 2, document: { save: { manager_name: 'Sam' }, clubs: [{}] } }
    expect(runSteps(doc, 2)).toEqual({
      schema_version: 3,
      document: { save: { name: 'Sam', manager_name: 'Sam' }, clubs: [{}] },
    })
  })
})

/** Valid today, but stored at version 1, for test chains without the shipped steps. */
const AT_1 = { ...schemaV3, schema_version: 1 }

describe('migrate', () => {
  it('returns a current document unchanged and unmigrated', () => {
    const outcome = migrate(schemaV3)

    expect(outcome.migrated).toBe(false)
    expect(outcome.stored).toEqual(schemaV3)
  })

  it('runs every step from the stored version to the current one, in order', () => {
    const chain: MigrationChain = {
      current: 3,
      steps: {
        1: (doc) => ({ ...(doc as object), schema_version: 2, trail: ['1→2'] }),
        2: (doc) => {
          const d = doc as { trail: string[] }
          return { ...d, schema_version: 3, trail: [...d.trail, '2→3'] }
        },
      },
    }

    const outcome = migrate(AT_1, chain)

    expect(outcome.migrated).toBe(true)
    expect(outcome.stored).toMatchObject({ schema_version: 3, trail: ['1→2', '2→3'] })
  })

  it('never mutates the document it is given', () => {
    const original = structuredClone(AT_1)
    const chain: MigrationChain = {
      current: 2,
      steps: {
        1: (doc) => {
          const d = doc as { schema_version: number; document: { save: { manager_name: string } } }
          d.schema_version = 2
          d.document.save.manager_name = 'Changed in place'
          return d
        },
      },
    }

    migrate(original, chain)

    expect(original).toEqual(AT_1)
  })

  it('refuses a document newer than the code as outdated', () => {
    const newer = { ...schemaV1, schema_version: CURRENT_SCHEMA_VERSION + 1 }

    expect(() => migrate(newer)).toThrowError(
      expect.objectContaining({ name: 'StorageError', kind: 'outdated' }),
    )
  })

  it('refuses a migrated document that fails validation', () => {
    const chain: MigrationChain = {
      current: 2,
      steps: {
        1: (doc) => {
          const d = doc as { document: { save: object } }
          return {
            ...d,
            schema_version: 2,
            document: { ...d.document, save: { ...d.document.save, manager_name: '' } },
          }
        },
      },
    }

    let thrown: unknown
    try {
      migrate(AT_1, chain)
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(Error)
    expect(isStorageError(thrown)).toBe(false)
  })

  it('refuses a chain with a missing step', () => {
    const chain: MigrationChain = {
      current: 3,
      steps: { 1: (doc) => ({ ...(doc as object), schema_version: 2 }) },
    }

    expect(() => migrate(AT_1, chain)).toThrowError(/no migration from schema_version 2/)
  })

  it.each([
    ['no schema_version', {}],
    ['a schema_version of 0', { schema_version: 0 }],
    ['a fractional schema_version', { schema_version: 1.5 }],
    ['a string schema_version', { schema_version: '1' }],
    ['nothing at all', null],
  ])('refuses a stored record with %s', (_, record) => {
    expect(() => migrate(record)).toThrowError(/no valid schema_version/)
  })

  it('refuses a step that does not produce the next version', () => {
    const chain: MigrationChain = { current: 2, steps: { 1: (doc) => doc } }

    expect(() => migrate(AT_1, chain)).toThrowError(/did not produce 2/)
  })
})

// ---------------------------------------------------------------------------
// The property suite: any valid stored document at a supported version.

const HALF_STARS = fc.integer({ min: 0, max: 10 }).map((n) => n / 2)
let counter = 0
const uuid = () =>
  fc.constant(null).map(() => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`)

const arbitraryPlayer = (clubId: string) =>
  fc
    .record({
      id: uuid(),
      name: fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim().length > 0),
      age: fc.option(fc.integer({ min: 14, max: 45 }), { nil: null }),
      scale: fc.constantFrom(...CURRENT_ABILITY_SCALES),
      floor: HALF_STARS,
      headroom: HALF_STARS,
      current: HALF_STARS,
      version: fc.integer({ min: 1, max: 50 }),
    })
    .map((p) => {
      const ceiling = Math.min(5, p.floor + p.headroom)
      return {
        id: p.id,
        club_id: clubId,
        name: p.name,
        age: p.age,
        current_ability_scale: p.scale,
        current_ability_stars: p.scale === 'first_team' ? Math.min(p.current, ceiling) : p.current,
        potential_floor: p.floor,
        potential_ceiling: ceiling,
        version: p.version,
      }
    })

const arbitraryClub = (saveId: string) =>
  fc
    .record({
      id: uuid(),
      name: fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim().length > 0),
      firstYear: fc.integer({ min: 2000, max: 2090 }),
      seasons: fc.integer({ min: 0, max: 3 }),
      version: fc.integer({ min: 1, max: 50 }),
    })
    .chain((club) =>
      fc
        .record({
          seasonIds: fc.tuple(...Array.from({ length: club.seasons }, () => uuid())),
          players: fc.array(arbitraryPlayer(club.id), { maxLength: 6 }),
          pointAtSeason: fc.boolean(),
        })
        .map(({ seasonIds, players, pointAtSeason }) => {
          const seasons = seasonIds.map((id, i) => ({
            id,
            club_id: club.id,
            label: `${club.firstYear + i}/${club.firstYear + i + 1}`,
            start_date: `${club.firstYear + i}-07-01`,
            end_date: `${club.firstYear + i + 1}-06-30`,
            version: 1,
          }))
          return {
            club: {
              id: club.id,
              save_id: saveId,
              name: club.name,
              tenure_start: `${club.firstYear}-07-01`,
              active_season_id: pointAtSeason && seasons.length > 0 ? seasons.at(-1)!.id : null,
              version: club.version,
            },
            seasons,
            players,
          }
        }),
    )

/** A valid stored document at schema_version 1, parsed as the store writes it. */
const arbitraryStoredV1 = fc
  .record({
    saveId: uuid(),
    manager: fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim().length > 0),
    saveType: fc.constantFrom(...SAVE_TYPES),
    game: fc.constantFrom(...GAME_LABELS),
    revision: fc.nat({ max: 1000 }),
  })
  .chain((save) =>
    fc
      .record({
        clubs: fc.array(arbitraryClub(save.saveId), { maxLength: 2 }),
        activeClub: fc.boolean(),
      })
      .map(({ clubs, activeClub }) => {
        const checked = validateSave({
          save: {
            id: save.saveId,
            name: save.manager,
            manager_name: save.manager,
            save_type: save.saveType,
            game_label: save.game,
            active_club_id: activeClub && clubs.length > 0 ? clubs[0].club.id : null,
            version: 1,
          },
          clubs: clubs.map((c) => c.club),
          seasons: clubs.flatMap((c) => c.seasons),
          players: clubs.flatMap((c) => c.players),
        })
        if (!checked.ok) {
          throw new Error(`generator made an invalid save: ${JSON.stringify(checked.rejections)}`)
        }
        const unnamed: Partial<Save> = { ...checked.value.save }
        delete unnamed.name
        return {
          schema_version: 1,
          revision: save.revision,
          document: { ...checked.value, save: unnamed },
          applied_batches: [],
        }
      }),
  )

/** The arbitrary for each supported stored version. Add one with every bump. */
const ARBITRARY: Record<number, fc.Arbitrary<unknown>> = {
  1: arbitraryStoredV1,
  // shortcut: the generator makes no transfer plans, so a v1 document is a v2 one; give it targets when a step reads them.
  2: arbitraryStoredV1.map((doc) => ({ ...doc, schema_version: 2 })),
  3: arbitraryStoredV1.map((doc) => ({
    ...doc,
    schema_version: 3,
    edited_at: '2026-12-21T12:00:00.000Z',
    document: { ...doc.document, save: { ...doc.document.save, name: 'Road to Europe' } },
  })),
}

describe('property: every valid document migrates', () => {
  it('has a generator for every schema version up to the current one', () => {
    for (let version = 1; version <= CURRENT_SCHEMA_VERSION; version++) {
      expect(ARBITRARY[version], `arbitrary for schema_version ${version}`).toBeDefined()
    }
  })

  it.each(Object.entries(ARBITRARY))(
    'any valid schema_version %s document migrates, deterministically, to one the latest validators accept',
    (_, arbitrary) => {
      fc.assert(
        fc.property(arbitrary, (doc) => {
          const frozen = structuredClone(doc)
          const first = migrate(structuredClone(doc), MIGRATIONS)
          const second = migrate(structuredClone(doc), MIGRATIONS)

          expect(first.stored.schema_version).toBe(CURRENT_SCHEMA_VERSION)
          expect(validateSave(first.stored.document).ok).toBe(true)
          expect(second.stored).toEqual(first.stored)
          expect(doc).toEqual(frozen)
        }),
        { numRuns: 200 },
      )
    },
  )
})
