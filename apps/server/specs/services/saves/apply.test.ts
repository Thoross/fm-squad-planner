import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { Batch } from '@thoross/fm-squad-planner-shared'
import { applyToBundle, CASCADES, COLLECTION } from '@/services/saves/apply.ts'
import { fullSave } from '../../fixtures/saveDocument.ts'

// The in-memory end state Group B judges. The SQL behind it is covered through
// the route in batch.test.ts; these cases are the cascades a delete runs.
const deleting = (entity: string, id: string): Batch =>
  ({ batch_id: crypto.randomUUID(), writes: [{ op: 'delete', entity, id, version: 1 }] }) as Batch

describe('applyToBundle', () => {
  it("deletes a club with everything under it and nulls the save's pointer to it", () => {
    const doc = fullSave()
    const club = doc.clubs[0]!

    const after = applyToBundle(doc, deleting('club', club.id))

    expect(after.save.active_club_id).toBeNull()
    for (const collection of [
      'clubs',
      'seasons',
      'players',
      'player_positions',
      'formations',
      'formation_positions',
      'depth_slots',
      'transfer_plans',
      'transfer_plan_sales',
      'transfer_plan_targets',
    ] as const) {
      expect(after[collection]).toEqual([])
    }
    expect(doc.clubs).toHaveLength(1)
  })

  it("nulls the club's pointer to a deleted formation and leaves its players alone", () => {
    const doc = fullSave()
    const formation = doc.formations[0]!
    const withPointer = {
      ...doc,
      clubs: [{ ...doc.clubs[0]!, active_formation_id: formation.id }],
    }

    const after = applyToBundle(withPointer, deleting('formation', formation.id))

    expect(after.clubs[0]!.active_formation_id).toBeNull()
    expect(after.formation_positions).toEqual([])
    expect(after.depth_slots).toEqual([])
    expect(after.players).toHaveLength(doc.players.length)
  })

  it('leaves the save as it was when the deleted row is not in it', () => {
    const doc = fullSave()

    expect(applyToBundle(doc, deleting('player', crypto.randomUUID()))).toEqual(doc)
  })
})

// CASCADES copies migration 0003's foreign keys by hand, as the client's local
// store does. This holds it to the schema: what a delete takes with it, at any
// depth, and which pointers it nulls.
const ownerUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!ownerUrl)('the cascades applyToBundle runs', () => {
  let owner: pg.Client
  const tables = new Set<string>(['saves', ...Object.values(COLLECTION), 'player_positions'])
  type Edge = { child: string; parent: string; action: string; pointer: string }
  let edges: Edge[]

  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    const { rows } = await owner.query<Edge>(
      `select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent,
              c.confdeltype as action, a.attname as pointer
         from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f' and c.confdeltype in ('c', 'n')`,
    )
    edges = rows.filter((e) => tables.has(e.child) && tables.has(e.parent))
  })

  afterAll(async () => {
    await owner.end()
  })

  // Every table a delete from `table` reaches by cascade, at any depth.
  const closure = (table: string, children: (t: string) => string[]): string[] => {
    const seen = new Set<string>()
    const visit = (t: string) => {
      for (const child of children(t)) {
        if (!seen.has(child)) {
          seen.add(child)
          visit(child)
        }
      }
    }
    visit(table)
    return [...seen].sort()
  }

  const ENTITY_OF = new Map<string, string>(
    Object.entries(COLLECTION).map(([entity, table]) => [table, entity]),
  )

  it('deletes the same tables the schema cascades to', () => {
    const fromSchema = (t: string) =>
      edges.filter((e) => e.action === 'c' && e.parent === t && e.child !== t).map((e) => e.child)
    const fromCascades = (t: string) => {
      const entity = ENTITY_OF.get(t) as keyof typeof CASCADES | undefined
      if (entity === undefined) return []
      const children = CASCADES[entity].children.map(([child]) => COLLECTION[child])
      return entity === 'player' ? [...children, 'player_positions'] : children
    }
    for (const table of Object.values(COLLECTION)) {
      // Every squad table also cascades from its club directly; the closure
      // through seasons, players and formations reaches the same rows.
      expect({ table, reach: closure(table, fromCascades) }).toEqual({
        table,
        reach: closure(table, fromSchema),
      })
    }
  })

  it('nulls the same pointers the schema sets null', () => {
    const fromSchema = edges
      .filter((e) => e.action === 'n')
      .map((e) => `${e.child}.${e.pointer} -> ${e.parent}`)
      .sort()
    const fromCascades = Object.entries(CASCADES)
      .flatMap(([entity, { pointers }]) =>
        pointers.map(
          ([holder, field]) =>
            `${holder === 'save' ? 'saves' : holder}.${field} -> ${COLLECTION[entity as keyof typeof CASCADES]}`,
        ),
      )
      .sort()
    expect(fromCascades).toEqual(fromSchema)
  })
})
