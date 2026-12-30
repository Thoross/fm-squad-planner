// The local store over real IndexedDB in Chromium (ADR 0020 §1): the shared
// conformance spec first, then what only the local store has — migrations,
// blocked storage, and what `deleteSave` clears from `meta`.
import { describe, expect, it, vi } from 'vite-plus/test'
import { isStorageError, type StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import { LOCAL_DB_NAME, META_KEYS, openLocalStore, type PendingWrites } from '#lib/storage/local.ts'
import { MIGRATIONS, type MigrationChain } from '#lib/storage/local/migrations.ts'
import { peek, poke } from './local/testing/peek'
import schemaV2 from './local/fixtures/schema-v2.json'
import { quotaFault } from './local/testing/quota-fault'
import { describeSaveStore } from './save-store.conformance'
import { batch, takeSeasonSnapshot } from './testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

/** A fresh database per store, so tests never see each other's saves. */
function freshName(): string {
  return `fmsp-local-test-${crypto.randomUUID()}`
}

describeSaveStore('local', () => openLocalStore({ name: freshName() }))

/** The shipped schema version, and the two a test chain adds past it. */
const NEXT = MIGRATIONS.current + 1
const AFTER_NEXT = NEXT + 1

/** A chain one step past the shipped one, as the next shape change will be. */
function chainToNext(
  step: (doc: Record<string, unknown>) => Record<string, unknown>,
): MigrationChain {
  return {
    current: MIGRATIONS.current + 1,
    steps: {
      ...MIGRATIONS.steps,
      [MIGRATIONS.current]: (doc) => step(doc as Record<string, unknown>),
    },
  }
}

const updateSave = (change: Record<string, unknown>) =>
  chainToNext((doc) => {
    const stored = doc as { document: { save: Record<string, unknown> } }
    return {
      ...doc,
      schema_version: NEXT,
      document: { ...stored.document, save: { ...stored.document.save, ...change } },
    }
  })
const renameManager = updateSave({ manager_name: 'Migrated' })

async function kindOf(promise: Promise<unknown>): Promise<StorageErrorKind | 'resolved'> {
  try {
    await promise
    return 'resolved'
  } catch (error) {
    if (isStorageError(error)) {
      return error.kind
    }
    throw error
  }
}

/** A save created by today's build, in a database of its own. */
async function savedByCurrentBuild() {
  const name = freshName()
  const store = await openLocalStore({ name })
  const doc = newSave()
  await store.createSave(doc, id())
  const original = await store.loadSave(doc.save.id)
  store.close()
  return { name, saveId: doc.save.id, original }
}

describe('the local store: schema migration', () => {
  it('migrates an older document lazily in loadSave and keeps the original as the backup', async () => {
    const { name, saveId, original } = await savedByCurrentBuild()
    const before = await peek(name, 'saves', saveId)

    const newer = await openLocalStore({ name, migrations: renameManager })
    const loaded = await newer.loadSave(saveId)

    expect(loaded.document.save.manager_name).toBe('Migrated')
    expect(loaded.revision).toBe(original.revision)
    expect(await peek(name, 'saves', saveId)).toMatchObject({ schema_version: NEXT })
    expect(await peek(name, 'backups', saveId)).toEqual(before)
    newer.close()
  })

  it('lists a version 2 save by its manager’s name and its newest row’s time', async () => {
    const { name, saveId } = await savedByCurrentBuild()
    const old = structuredClone(schemaV2)
    old.document.players[0].updated_at = '2026-12-01T09:00:00.000Z'
    await poke(name, 'saves', saveId, old)

    const store = await openLocalStore({ name })
    expect(await store.listSaves()).toMatchObject([
      { name: 'Frozen Fixture', edited_at: '2026-12-01T09:00:00.000Z' },
    ])
    store.close()
  })

  it('keeps only the most recent pre-migration copy', async () => {
    const { name, saveId } = await savedByCurrentBuild()
    const toNext = await openLocalStore({ name, migrations: renameManager })
    await toNext.loadSave(saveId)
    toNext.close()
    const atNext = await peek(name, 'saves', saveId)

    const toAfterNext: MigrationChain = {
      current: AFTER_NEXT,
      steps: {
        ...renameManager.steps,
        [NEXT]: (doc) => ({ ...(doc as object), schema_version: AFTER_NEXT }),
      },
    }
    const later = await openLocalStore({ name, migrations: toAfterNext })
    await later.loadSave(saveId)

    expect(await peek(name, 'backups', saveId)).toEqual(atNext)
    later.close()
  })

  it('writes nothing when the migrated document fails validation', async () => {
    const { name, saveId, original } = await savedByCurrentBuild()
    const before = await peek(name, 'saves', saveId)
    const breaksTheSave = updateSave({ active_club_id: id() })

    const newer = await openLocalStore({ name, migrations: breaksTheSave })
    expect(await kindOf(newer.loadSave(saveId))).toBe('unavailable')
    newer.close()

    expect(await peek(name, 'saves', saveId)).toEqual(before)
    expect(await peek(name, 'backups', saveId)).toBeUndefined()
    const current = await openLocalStore({ name })
    expect(await current.loadSave(saveId)).toEqual(original)
    current.close()
  })

  it('refuses to read or write a document newer than the code, as outdated', async () => {
    const { name, saveId, original } = await savedByCurrentBuild()
    const newer = await openLocalStore({ name, migrations: renameManager })
    await newer.loadSave(saveId)
    newer.close()

    const older = await openLocalStore({ name })
    const player = original.document.players[0]
    expect(await kindOf(older.loadSave(saveId))).toBe('outdated')
    expect(await kindOf(older.listSaves())).toBe('outdated')
    expect(await kindOf(older.isCurrent(saveId, original.revision))).toBe('outdated')
    expect(
      await kindOf(
        older.applyBatch(
          saveId,
          batch([{ op: 'update', entity: 'player', row: { ...player, version: 1 } }]),
        ),
      ),
    ).toBe('outdated')
    expect(await peek(name, 'saves', saveId)).toMatchObject({ schema_version: NEXT })
    older.close()
  })
})

describe('the local store: deleteSave clears what the save owns', () => {
  it('removes the backup, the active entry and a pending upload naming the save', async () => {
    const { name, saveId } = await savedByCurrentBuild()
    const migrating = await openLocalStore({ name, migrations: renameManager })
    const loaded = await migrating.loadSave(saveId)
    await poke(name, 'meta', META_KEYS.pendingUpload, {
      user_id: id(),
      save_id: saveId,
      batch_id: id(),
      revision: loaded.revision,
    })

    expect(await migrating.deleteSave(saveId, loaded.revision)).toEqual({ outcome: 'deleted' })

    expect(await peek(name, 'backups', saveId)).toBeUndefined()
    expect(await peek(name, 'meta', META_KEYS.activeSave)).toBeUndefined()
    expect(await peek(name, 'meta', META_KEYS.pendingUpload)).toBeUndefined()
    migrating.close()
  })

  it('leaves a pending upload and the active entry that name another save', async () => {
    const name = freshName()
    const store = await openLocalStore({ name })
    const doc = newSave()
    await store.createSave(doc, id())
    const otherSave = id()
    const pending = { user_id: id(), save_id: otherSave, batch_id: id(), revision: 0 }
    await poke(name, 'meta', META_KEYS.pendingUpload, pending)
    await store.setActiveSave(otherSave)

    await store.deleteSave(doc.save.id, 0)

    expect(await peek(name, 'meta', META_KEYS.pendingUpload)).toEqual(pending)
    expect(await peek(name, 'meta', META_KEYS.activeSave)).toBe(otherSave)
    store.close()
  })
})

describe('the local store: what the upload keeps', () => {
  it('keeps a pending upload until it is cleared, or its save is deleted', async () => {
    const store = await openLocalStore({ name: freshName() })
    const doc = newSave()
    await store.createSave(doc, id())
    const pending = {
      user_id: 'kp_sam',
      save_id: doc.save.id,
      batch_id: id(),
      revision: 0,
      name: 'Sam Okafor (2)',
      fresh_ids: [id()],
    }
    expect(await store.pendingUpload()).toBeNull()

    expect(await store.keepPendingUpload(pending)).toEqual(pending)
    // Another tab's, for the same upload, gives way to it.
    expect(await store.keepPendingUpload({ ...pending, batch_id: id() })).toEqual(pending)
    expect(await store.pendingUpload()).toEqual(pending)
    const later = { ...pending, revision: 1 }
    expect(await store.keepPendingUpload(later)).toEqual(later)
    expect(await store.pendingUpload()).toEqual(later)
    await store.clearPendingUpload()
    expect(await store.pendingUpload()).toBeNull()

    await store.keepPendingUpload(pending)
    await store.deleteSave(doc.save.id, 0)
    expect(await store.pendingUpload()).toBeNull()
    store.close()
  })

  it('remembers a decline for that user only', async () => {
    const store = await openLocalStore({ name: freshName() })
    await store.declineUpload('kp_sam')

    expect(await store.uploadDeclined('kp_sam')).toBe(true)
    expect(await store.uploadDeclined('kp_alex')).toBe(false)
    store.close()
  })
})

describe('the local store: opening', () => {
  it('keeps its saves in the fmsp-local database by default', async () => {
    const store = await openLocalStore()
    const doc = newSave()
    await store.createSave(doc, id())

    expect(await peek(LOCAL_DB_NAME, 'saves', doc.save.id)).toBeDefined()
    await store.deleteSave(doc.save.id, 0)
    store.close()
  })

  it('fails to open with unavailable when IndexedDB refuses, with no memory-only fallback', async () => {
    const blocked = {
      open() {
        throw new DOMException(
          'The user denied permission to access the database.',
          'SecurityError',
        )
      },
    } as unknown as IDBFactory

    expect(await kindOf(openLocalStore({ name: freshName(), indexedDB: blocked }))).toBe(
      'unavailable',
    )
  })

  it('fails to open with unavailable when the browser has no IndexedDB at all', async () => {
    vi.stubGlobal('indexedDB', undefined)
    try {
      expect(await kindOf(openLocalStore({ name: freshName() }))).toBe('unavailable')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('fails to open with unavailable when a newer build left the database at a later layout', async () => {
    const name = freshName()
    await new Promise<void>((resolve, reject) => {
      const opening = indexedDB.open(name, 2)
      opening.onsuccess = () => {
        opening.result.close()
        resolve()
      }
      opening.onerror = () => reject(opening.error)
    })

    expect(await kindOf(openLocalStore({ name }))).toBe('unavailable')
  })

  it('fails to open with unavailable when another tab blocks the open', async () => {
    // Only a layout upgrade can be blocked, and DB_VERSION is still 1, so the
    // browser's blocked event is played by a stand-in request.
    const blockedByAnotherTab = {
      open() {
        const opening: Partial<IDBOpenDBRequest> = {}
        queueMicrotask(() =>
          opening.onblocked?.call(
            opening as IDBOpenDBRequest,
            new Event('blocked') as IDBVersionChangeEvent,
          ),
        )
        return opening
      },
    } as unknown as IDBFactory

    expect(
      await kindOf(openLocalStore({ name: freshName(), indexedDB: blockedByAnotherTab })),
    ).toBe('unavailable')
  })
})

describe('the local store: the active save', () => {
  it('is the one save from its creation (server ADR 0009 §4)', async () => {
    const store = await openLocalStore({ name: freshName() })
    await store.createSave(newSave(), id())

    expect(await store.listSaves()).toMatchObject([{ is_active: true }])
    store.close()
  })
})

describe('the local store: quota exceeded', () => {
  /** A save with a migration backup and an Advance Season snapshot, over a faulty database. */
  async function fullStore({ withBackup }: { withBackup: boolean }) {
    const { name, saveId } = await savedByCurrentBuild()
    const fault = quotaFault()
    const store = await openLocalStore({
      name,
      indexedDB: fault.factory,
      migrations: withBackup ? renameManager : undefined,
    })
    const loaded = await store.loadSave(saveId)
    const { snapshot, revision } = await takeSeasonSnapshot(
      store,
      saveId,
      loaded.document.clubs[0],
      2027,
    )
    const player = loaded.document.players[0]
    const edit = batch([
      { op: 'update', entity: 'player', row: { ...player, age: 40, version: 1 } },
    ])
    return { name, saveId, store, fault, snapshot, revision, edit }
  }

  it('drops the backup and retries once, applying the batch', async () => {
    const { name, saveId, store, fault, edit, revision } = await fullStore({ withBackup: true })
    expect(await peek(name, 'backups', saveId)).toBeDefined()
    fault.failWrites('saves', 1)

    const result = await store.applyBatch(saveId, edit)

    expect(result).toMatchObject({ outcome: 'applied', revision: revision + 1 })
    expect(await peek(name, 'backups', saveId)).toBeUndefined()
    store.close()
  })

  it('does not write back the backup it dropped when the retried write migrates', async () => {
    const { name, saveId } = await savedByCurrentBuild()
    const toNext = await openLocalStore({ name, migrations: renameManager })
    await toNext.loadSave(saveId)
    toNext.close()
    const toAfterNext: MigrationChain = {
      current: AFTER_NEXT,
      steps: {
        ...renameManager.steps,
        [NEXT]: (doc) => ({ ...(doc as object), schema_version: AFTER_NEXT }),
      },
    }
    const fault = quotaFault()
    const later = await openLocalStore({ name, migrations: toAfterNext, indexedDB: fault.factory })
    fault.failWrites('saves', 1)

    const loaded = await later.loadSave(saveId)

    expect(loaded.document.save.manager_name).toBe('Migrated')
    expect(await peek(name, 'saves', saveId)).toMatchObject({ schema_version: AFTER_NEXT })
    expect(await peek(name, 'backups', saveId)).toBeUndefined()
    later.close()
  })

  it('rejects with full when there is no backup to drop, applying nothing and keeping the snapshot', async () => {
    const { saveId, store, fault, edit, revision, snapshot } = await fullStore({
      withBackup: false,
    })
    fault.failWrites('saves', 1)

    expect(await kindOf(store.applyBatch(saveId, edit))).toBe('full')

    expect(await store.isCurrent(saveId, revision)).toBe(true)
    expect(await store.getSnapshot(saveId)).toEqual(snapshot)
    store.close()
  })

  it('rejects with unavailable when the retry fails for another reason, applying nothing', async () => {
    const { saveId, store, fault, edit, revision } = await fullStore({ withBackup: true })
    fault.failWrites('saves', 1)
    fault.failWrites('saves', 1, 'UnknownError')

    expect(await kindOf(store.applyBatch(saveId, edit))).toBe('unavailable')

    expect(await store.isCurrent(saveId, revision)).toBe(true)
    store.close()
  })

  it('rejects with full when setting the active save is over quota', async () => {
    const { name, saveId } = await savedByCurrentBuild()
    const fault = quotaFault()
    const store = await openLocalStore({ name, indexedDB: fault.factory })
    fault.failWrites('meta', 1)

    expect(await kindOf(store.setActiveSave(saveId))).toBe('full')
    store.close()
  })

  it('rejects with full when the retry fails too, still keeping the snapshot', async () => {
    const { name, saveId, store, fault, edit, revision, snapshot } = await fullStore({
      withBackup: true,
    })
    fault.failWrites('saves', Infinity)

    expect(await kindOf(store.applyBatch(saveId, edit))).toBe('full')

    expect(await peek(name, 'backups', saveId)).toBeUndefined()
    expect(await store.isCurrent(saveId, revision)).toBe(true)
    expect(await store.getSnapshot(saveId)).toEqual(snapshot)
    store.close()
  })
})

describe('the local store: what an ended session left unsent', () => {
  it('keeps one stash per expiry, oldest first, and takes one again in its place', async () => {
    const name = freshName()
    const store = await openLocalStore({ name })
    const stash = (save_name: string): PendingWrites => ({
      id: id(),
      user_id: 'kp_sam',
      save_id: id(),
      save_name,
      in_flight: null,
      waiting: [],
      queued: [],
    })
    const [first, second] = [stash('First career'), stash('Road to Europe')]
    expect(await store.pendingWrites()).toEqual([])

    await store.keepPendingWrites(first)
    await store.keepPendingWrites(second)
    expect(await peek(name, 'meta', 'pending-writes')).toEqual([first, second])

    const again = { ...first, save_name: 'Renamed' }
    await store.keepPendingWrites(again)
    expect(await store.pendingWrites()).toEqual([again, second])

    await store.dropPendingWrites([first.id])
    expect(await store.pendingWrites()).toEqual([second])
    store.close()
  })
})
