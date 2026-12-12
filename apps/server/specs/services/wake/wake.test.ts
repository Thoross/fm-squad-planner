import { describe, expect, it } from 'vite-plus/test'
import type { Db } from '@/db/client.ts'
import { createLogger } from '@/logger/index.ts'
import { createApp } from '@/app.ts'
import { defaultConfig as config } from '../../fixtures/defaultConfig.ts'

// A fake Db: the wake route's behaviour does not depend on Postgres here.
const fakeDb = (behaviour: 'ok' | 'fail'): Db => ({
  withUser: async () => {
    throw new Error('not used')
  },
  withAnonymous: async (fn) => {
    if (behaviour === 'fail') throw new Error('connection refused')
    return fn({ query: async () => ({ rows: [{ '?column?': 1 }] }) as never })
  },
  resolveUser: async () => {
    throw new Error('not used')
  },
  close: async () => {},
})

const quietLogger = createLogger(() => {})

const originAuth = { 'X-Origin-Auth': 'current-origin-secret' }

describe('GET /v1/wake', () => {
  it('answers 204 with no body and needs only the origin secret', async () => {
    const app = createApp(fakeDb('ok'), config, quietLogger)
    const res = await app.request('/v1/wake', { headers: originAuth })
    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
  })

  it('answers 503 with no body when the query fails', async () => {
    const app = createApp(fakeDb('fail'), config, quietLogger)
    const res = await app.request('/v1/wake', { headers: originAuth })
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
    const res = await createApp(db, config, quietLogger).request('/healthz')
    expect(res.status).toBe(200)
    expect(queried).toBe(false)
  })
})
