import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, type Db } from '@/db/client.ts'
import { apiHeaders, appWithIssuer } from '../../fixtures/authedApp.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// GET /v1/saves (listSaves), through the full app as a signed-in user. Saves
// themselves arrive with ticket 07, which covers the list with rows in it.
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl)('GET /v1/saves', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subject = `kp_${randomUUID()}`

  const list = async () =>
    appWithIssuer(db, issuer).request('/v1/saves', {
      headers: apiHeaders(await issuer.sign({ sub: subject })),
    })

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer()
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = $1', [subject])
    await owner.end()
    await db.close()
    await issuer.close()
  })

  it('answers [] to a fresh signed-in user', async () => {
    const res = await list()
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual([])
  })

  it('creates exactly one users row across repeated requests', async () => {
    await Promise.all([list(), list()])
    await list()
    const { rows } = await owner.query('select id from users where subject = $1', [subject])
    expect(rows).toHaveLength(1)
  })

  it('refuses a caller with no token', async () => {
    const res = await appWithIssuer(db, issuer).request('/v1/saves', { headers: apiHeaders() })
    expect(res.status).toBe(401)
  })
})
