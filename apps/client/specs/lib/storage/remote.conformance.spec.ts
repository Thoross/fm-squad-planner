// The remote store over the real API image (ADR 0020 §§1–2), through the real
// session, signed in with the token seam. `npm run stack` starts the API.
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { environmentFor } from '#lib/auth/environment.ts'
import { SEAM_MARKER, openSeam } from '#lib/auth/seam.ts'
import { Session } from '#lib/auth/session.svelte.ts'
import { CALLBACK_PATH } from '#lib/auth/token-source.ts'
import { openRemoteStore } from '#lib/storage/remote.ts'
import { describeSaveStore } from './save-store.conformance'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

/** The stack's one port (specs/api-stack/compose.yaml). */
const API = 'http://127.0.0.1:58080'

/** A store for a user the API has never seen, so it holds no saves. */
async function openAsNewUser() {
  const minted = await fetch(`${API}/test-token?sub=${id()}`)
  localStorage.setItem(SEAM_MARKER, await minted.text())
  const session = new Session({
    environment: { ...environmentFor('staging.fmsquad.app')!, apiOrigin: API },
    open: async () => openSeam(),
    // Restores without the hint, and without a wake call per test.
    pathname: CALLBACK_PATH,
  })
  return openRemoteStore(session, () => {})
}

beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())

describeSaveStore('remote', openAsNewUser)

describe('the remote store: the account limits', () => {
  it('has room until the third save, then is full by save count', async () => {
    const store = await openAsNewUser()
    for (let saves = 0; saves < 3; saves++) {
      await store.checkCapacity(newSave())
      expect((await store.createSave(newSave(), id())).outcome).toBe('applied')
    }
    const full = { kind: 'full', reason: 'save_count' }

    await expect(store.checkCapacity(newSave())).rejects.toMatchObject(full)
    await expect(store.createSave(newSave(), id())).rejects.toMatchObject(full)
  })

  it('is full by bytes for a document over the cap', async () => {
    const store = await openAsNewUser()
    const document = newSave()
    document.players[0].notes = 'x'.repeat(10 * 1024 * 1024)

    await expect(store.checkCapacity(document)).rejects.toMatchObject({
      kind: 'full',
      reason: 'bytes',
    })
  })

  it('reads a rate limit, and how long to wait, across origins', async () => {
    const store = await openAsNewUser()
    const invalid = { ...newSave(), clubs: [] }
    for (let attempts = 0; attempts < 10; attempts++) {
      expect((await store.createSave(invalid, id())).outcome).toBe('invalid')
    }

    await expect(store.createSave(invalid, id())).rejects.toMatchObject({
      kind: 'rate_limited',
      reason: 'create_save',
      scope: 'account',
      retryAfter: expect.any(Number),
    })
  })
})
