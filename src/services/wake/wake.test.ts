import { describe, expect, it } from 'vitest'
import type { Db } from '../../db/client.js'
import { createLogger } from '../../logger/index.js'
import { createApp } from '../../app.js'

// A fake Db: the wake route's behaviour does not depend on Postgres here.
const fakeDb = (behaviour: 'ok' | 'fail'): Db => ({
  withUser: async () => {
    throw new Error('not used')
  },
  withAnonymous: async (fn) => {
    if (behaviour === 'fail') throw new Error('connection refused')
    return fn({ query: async () => ({ rows: [{ '?column?': 1 }] }) as never })
  },
  close: async () => {},
})

const quietLogger = createLogger(() => {})

describe('GET /v1/wake', () => {
  it('answers 204 with no body and needs no headers', async () => {
    const app = createApp(fakeDb('ok'), quietLogger)
    const res = await app.request('/v1/wake')
    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
  })

  it('answers 503 with no body when the query fails', async () => {
    const app = createApp(fakeDb('fail'), quietLogger)
    const res = await app.request('/v1/wake')
    expect(res.status).toBe(503)
    expect(await res.text()).toBe('')
  })

  it('does not touch the database for the health check', async () => {
    let queried = false
    const db: Db = {
      ...fakeDb('ok'),
      withAnonymous: async () => {
        queried = true
        throw new Error('should not be called')
      },
    }
    const res = await createApp(db, quietLogger).request('/healthz')
    expect(res.status).toBe(200)
    expect(queried).toBe(false)
  })
})
