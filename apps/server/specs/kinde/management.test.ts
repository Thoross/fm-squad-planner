import { afterAll, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createKindeManagement } from '@/kinde/management.ts'
import { movableClock } from '../fixtures/clock.ts'
import { startKindeStub, stubConfig, type KindeStub } from '../fixtures/kindeStub.ts'

// The Management API client (ADR 0019 §3, ADR 0018 §3): a token minted on the
// first call and cached until shortly before it expires, and a user delete
// that answers whether Kinde confirmed it, never throwing.
describe('createKindeManagement', () => {
  let stub: KindeStub

  beforeEach(async () => {
    await stub?.close()
    stub = await startKindeStub()
  })
  afterAll(() => stub.close())

  it('waits about 5 s by default', async () => {
    const { url, clientId, clientSecret } = stubConfig(stub)
    expect(await createKindeManagement({ url, clientId, clientSecret }).deleteUser('kp_one')).toBe(
      true,
    )
  })

  it('mints nothing until the first call', () => {
    createKindeManagement(stubConfig(stub))
    expect(stub.mints).toHaveLength(0)
  })

  it('mints a client-credentials token for the Management API audience', async () => {
    const kinde = createKindeManagement(stubConfig(stub))
    await kinde.deleteUser('kp_one')

    expect(stub.mints).toHaveLength(1)
    const form = new URLSearchParams(stub.mints[0]!.body)
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'client_credentials',
      client_id: stub.clientId,
      client_secret: stub.clientSecret,
      audience: `${stub.url}/api`,
    })
  })

  it('deletes the user named by the subject, with the minted token', async () => {
    const kinde = createKindeManagement(stubConfig(stub))

    expect(await kinde.deleteUser('kp_one')).toBe(true)
    expect(stub.calls).toEqual([
      expect.objectContaining({
        method: 'DELETE',
        path: '/api/v1/user',
        query: { id: 'kp_one' },
        authorization: 'Bearer stub-token-1',
      }),
    ])
  })

  it('asks Kinde for a password reset on the user named by the subject', async () => {
    const kinde = createKindeManagement(stubConfig(stub))

    expect(await kinde.requestPasswordReset('kp_one')).toBe(true)
    expect(stub.calls).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        path: '/api/v1/user',
        query: { id: 'kp_one' },
        authorization: 'Bearer stub-token-1',
        contentType: 'application/json',
      }),
    ])
    expect(JSON.parse(stub.calls[0]!.body)).toEqual({ is_password_reset_requested: true })
  })

  it('answers false when Kinde refuses the password reset', async () => {
    const kinde = createKindeManagement(stubConfig(stub))
    stub.setApi('fail')
    expect(await kinde.requestPasswordReset('kp_one')).toBe(false)
  })

  it('reuses the cached token until shortly before it expires', async () => {
    const clock = movableClock('2026-11-23T12:00:00Z')
    stub.setExpiresIn(3600)
    const kinde = createKindeManagement(stubConfig(stub), clock.now)

    await kinde.deleteUser('kp_one')
    clock.set('2026-11-23T12:58:00Z')
    await kinde.deleteUser('kp_two')
    expect(stub.mints).toHaveLength(1)

    clock.set('2026-11-23T12:59:01Z')
    await kinde.deleteUser('kp_three')
    expect(stub.mints).toHaveLength(2)
    expect(stub.calls.map((call) => call.authorization)).toEqual([
      'Bearer stub-token-1',
      'Bearer stub-token-1',
      'Bearer stub-token-2',
    ])
  })

  it('answers false when Kinde refuses the delete, and keeps the token', async () => {
    const kinde = createKindeManagement(stubConfig(stub))
    stub.setApi('fail')

    expect(await kinde.deleteUser('kp_one')).toBe(false)
    stub.setApi('ok')
    expect(await kinde.deleteUser('kp_one')).toBe(true)
    expect(stub.mints).toHaveLength(1)
  })

  it('answers false when the delete times out', async () => {
    const kinde = createKindeManagement(stubConfig(stub, 100))
    stub.setApi('hang')

    const started = Date.now()
    expect(await kinde.deleteUser('kp_one')).toBe(false)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('answers false, and calls nothing, when the mint fails', async () => {
    const kinde = createKindeManagement(stubConfig(stub))
    stub.setToken('fail')

    expect(await kinde.deleteUser('kp_one')).toBe(false)
    expect(stub.calls).toHaveLength(0)

    stub.setToken('ok')
    expect(await kinde.deleteUser('kp_one')).toBe(true)
  })

  it('counts the mint inside the same timeout', async () => {
    const kinde = createKindeManagement(stubConfig(stub, 100))
    stub.setToken('hang')

    expect(await kinde.deleteUser('kp_one')).toBe(false)
    expect(stub.calls).toHaveLength(0)
  })

  it('answers false when Kinde cannot be reached at all', async () => {
    const kinde = createKindeManagement({ ...stubConfig(stub), url: 'http://127.0.0.1:1' })
    expect(await kinde.deleteUser('kp_one')).toBe(false)
  })

  it('answers false for a mint whose body is not a token', async () => {
    const kinde = createKindeManagement(stubConfig(stub))
    stub.setToken('garbage')
    expect(await kinde.deleteUser('kp_one')).toBe(false)
    expect(stub.calls).toHaveLength(0)
  })

  describe('listUserIds', () => {
    const fiveUsers = ['kp_1', 'kp_2', 'kp_3', 'kp_4', 'kp_5']

    it('walks every page and answers every user id', async () => {
      const kinde = createKindeManagement(stubConfig(stub))
      stub.setUsers(async () => fiveUsers)

      expect(await kinde.listUserIds()).toEqual(new Set(fiveUsers))
      // Pages of LIST_PAGE_SIZE: three calls, the first without a token.
      expect(stub.calls.map((call) => call.query)).toEqual([
        { page_size: '500' },
        { page_size: '500', next_token: '2' },
        { page_size: '500', next_token: '4' },
      ])
      expect(stub.calls.every((call) => call.authorization === 'Bearer stub-token-1')).toBe(true)
    })

    it('answers an empty set for an environment with no users', async () => {
      const kinde = createKindeManagement(stubConfig(stub))
      expect(await kinde.listUserIds()).toEqual(new Set())
    })

    it('answers undefined when any page fails, so no partial list is used', async () => {
      const kinde = createKindeManagement(stubConfig(stub))
      stub.setUsers(async () => fiveUsers)
      stub.onCall(async (call) => (call.query.next_token === '2' ? 'fail' : undefined))

      expect(await kinde.listUserIds()).toBeUndefined()
    })

    it.each(['garbage', 'hang'] as const)(
      'answers undefined for a page that is %s',
      async (mode) => {
        const kinde = createKindeManagement(stubConfig(stub, 100))
        stub.setApi(mode)
        expect(await kinde.listUserIds()).toBeUndefined()
      },
    )

    it('answers undefined for a user without a string id', async () => {
      const kinde = createKindeManagement(stubConfig(stub))
      stub.setUsers(async () => ['kp_1', 7 as unknown as string])
      expect(await kinde.listUserIds()).toBeUndefined()
    })

    it('answers undefined when the mint fails', async () => {
      const kinde = createKindeManagement(stubConfig(stub))
      stub.setToken('fail')
      expect(await kinde.listUserIds()).toBeUndefined()
      expect(stub.calls).toHaveLength(0)
    })
  })

  describe('userExists', () => {
    it('answers true for a user Kinde holds, and false on its USER_INVALID', async () => {
      const kinde = createKindeManagement(stubConfig(stub))
      stub.setUsers(async () => ['kp_1'])

      expect(await kinde.userExists('kp_1')).toBe(true)
      expect(await kinde.userExists('kp_2')).toBe(false)
      expect(stub.calls.map((call) => [call.method, call.path, call.query])).toEqual([
        ['GET', '/api/v1/user', { id: 'kp_1' }],
        ['GET', '/api/v1/user', { id: 'kp_2' }],
      ])
    })

    it.each(['fail', 'hang', 'refuse'] as const)(
      'answers undefined when the call is %s',
      async (mode) => {
        const kinde = createKindeManagement(stubConfig(stub, 100))
        stub.setApi(mode)
        expect(await kinde.userExists('kp_1')).toBeUndefined()
      },
    )
  })
})
