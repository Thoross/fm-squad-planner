// A SaveStore whose writes the test answers by hand, for the queue's timing
// and failure paths. Reads are not scripted; the specs that need real ones use
// the local store.
import type { Batch, BatchResult } from '@thoross/fm-squad-planner-shared'
import type { RemoteStore } from '#lib/storage/remote.ts'
import { vi } from 'vite-plus/test'

export interface Sent {
  readonly batch: Batch
  resolve(result: BatchResult): void
  reject(error: unknown): void
}

/** It has the account's one extra method too, so a spec can use it as either. */
export interface ScriptedStore extends RemoteStore {
  /** Every `applyBatch` call so far, oldest first, each waiting for an answer. */
  readonly sent: Sent[]
}

export function scriptedStore(): ScriptedStore {
  const sent: Sent[] = []
  const unscripted = () => Promise.reject(new Error('not scripted'))
  return {
    sent,
    listSaves: vi.fn(unscripted),
    loadSave: vi.fn(unscripted),
    createSave: vi.fn(unscripted),
    deleteSave: vi.fn(unscripted),
    setActiveSave: vi.fn(unscripted),
    isCurrent: vi.fn(unscripted),
    getSnapshot: vi.fn(unscripted),
    checkCapacity: vi.fn(unscripted),
    applyBatch: vi.fn(
      (_saveId: string, batch: Batch) =>
        new Promise<BatchResult>((resolve, reject) => sent.push({ batch, resolve, reject })),
    ),
  }
}

/** `applied` for every write in `batch`, one version up from its base. */
export function appliedFor(
  batch: Batch,
  revision: number,
): Extract<BatchResult, { outcome: 'applied' }> {
  return {
    outcome: 'applied',
    batch_id: batch.batch_id,
    revision,
    versions: batch.writes.flatMap((write) =>
      write.op === 'delete'
        ? []
        : [
            {
              entity: write.entity,
              id: write.row.id,
              version: write.op === 'create' ? 1 : write.row.version + 1,
            },
          ],
    ),
  }
}
