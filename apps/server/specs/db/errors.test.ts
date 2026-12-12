import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { isForeignKeyViolation, isPrimaryKeyViolation } from '@/db/errors.ts'
import { failure } from '../fixtures/failure.ts'

describe('isForeignKeyViolation', () => {
  it('is true for a foreign_key_violation (23503)', () => {
    expect(isForeignKeyViolation(Object.assign(new Error('fk'), { code: '23503' }))).toBe(true)
  })

  it('is true for a restrict_violation (23001), which Postgres 18 raises for RESTRICT', () => {
    expect(isForeignKeyViolation(Object.assign(new Error('fk'), { code: '23001' }))).toBe(true)
  })

  it('is false for any other SQLSTATE, a plain error, or a non-error', () => {
    expect(isForeignKeyViolation(Object.assign(new Error('dup'), { code: '23505' }))).toBe(false)
    expect(isForeignKeyViolation(new Error('no code'))).toBe(false)
    expect(isForeignKeyViolation({ code: '23503' })).toBe(false)
    expect(isForeignKeyViolation(undefined)).toBe(false)
  })
})

describe('isPrimaryKeyViolation', () => {
  const unique = (constraint: unknown) =>
    Object.assign(new Error('dup'), { code: '23505', constraint })

  it('is true for a unique_violation (23505) on a primary key', () => {
    expect(isPrimaryKeyViolation(unique('players_pkey'))).toBe(true)
  })

  it('is false for another unique constraint, another SQLSTATE, or a non-error', () => {
    expect(isPrimaryKeyViolation(unique('formation_positions_formation_id_slot_code_key'))).toBe(
      false,
    )
    expect(isPrimaryKeyViolation(unique(undefined))).toBe(false)
    expect(
      isPrimaryKeyViolation(
        Object.assign(new Error('fk'), { code: '23503', constraint: 'x_pkey' }),
      ),
    ).toBe(false)
    expect(isPrimaryKeyViolation({ code: '23505', constraint: 'x_pkey' })).toBe(false)
  })
})

// Against the real Postgres 18, so the SQLSTATEs above are the ones it raises.
const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)('isForeignKeyViolation against Postgres', () => {
  let client: pg.Client

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url })
    await client.connect()
    await client.query(`
      create temp table fk_parent (id int primary key);
      create temp table fk_child_noaction (parent_id int references fk_parent (id));
      create temp table fk_child_restrict (parent_id int references fk_parent (id) on delete restrict);
      insert into fk_parent values (1), (2);
      insert into fk_child_noaction values (1);
      insert into fk_child_restrict values (2);
    `)
  })

  afterAll(async () => {
    await client.end()
  })

  const queryFailure = (sql: string) => failure(client.query(sql))

  it('classifies a missing parent', async () => {
    const error = await queryFailure('insert into fk_child_noaction values (99)')
    expect(error).toMatchObject({ code: '23503' })
    expect(isForeignKeyViolation(error)).toBe(true)
  })

  it('classifies a primary-key collision by its constraint name', async () => {
    const error = await queryFailure('insert into fk_parent values (1)')
    expect(error).toMatchObject({ code: '23505', constraint: 'fk_parent_pkey' })
    expect(isPrimaryKeyViolation(error)).toBe(true)
  })

  it('classifies a RESTRICT delete, raised as 23001', async () => {
    const error = await queryFailure('delete from fk_parent where id = 2')
    expect(error).toMatchObject({ code: '23001' })
    expect(isForeignKeyViolation(error)).toBe(true)
  })
})
