// The remote SaveStore: the API as the authority (ADR 0002, server ADR 0009).
// It calls the API through `session.fetch` only, so it never sees a token
// (ADR 0025 §2), and turns every answer into an outcome or a `StorageError`.
//
// A plain `.ts` module: it never imports Svelte and never mints ids.
import {
  StorageError,
  WIRE_HEADER,
  WIRE_VERSION,
  batchResultSchema,
  deleteSaveConflictSchema,
  errorEnvelopeSchema,
  isStorageError,
  loadedSaveSchema,
  saveSummarySchema,
  snapshotSchema,
  type ApiErrorKind,
  type Batch,
  type BatchResult,
  type DeleteSaveResult,
  type LoadedSave,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type SaveSummary,
  type Snapshot,
} from '@thoross/fm-squad-planner-shared'
import { isUnauthenticated } from '#lib/auth/token-source.ts'

/** How long one attempt may take (ADR 0025 §6). The first may wake the API. */
const FIRST_CALL_TIMEOUT_MS = 20_000
const TIMEOUT_MS = 10_000

/** The waits before each retry of a transient failure (ADR 0002 §4). */
const BACK_OFF_MS = [500, 2_000]
/** An attempt that timed out has made the user wait already: retried once (ADR 0025 §6). */
const MAX_TIMEOUTS = 2

/** The session's half of the seam. */
export interface ApiSession {
  fetch(path: string, init?: RequestInit): Promise<Response>
}

export interface RemoteStore extends SaveStore {
  /**
   * Whether the account has room for `document`, before an upload or an import.
   * Rejects with `full` when it does not. Advisory: `createSave` enforces the
   * cap itself. Not on `SaveStore`, since only the server has a cap (ADR 0002 §9).
   */
  checkCapacity(document: SaveBundle): Promise<void>
  /** As on `SaveStore`. `backOff` is the wait before each retry: an upload passes none, having its own (ADR 0010 §4). */
  listSaves(backOff?: readonly number[]): Promise<SaveSummary[]>
  createSave(
    document: SaveBundle,
    batchId: string,
    backOff?: readonly number[],
  ): Promise<BatchResult>
}

/**
 * Open one per page load: its first call gets the longer timeout. `onoutdated`
 * hears of every call the API refuses because this client is too old.
 */
export function openRemoteStore(session: ApiSession, onoutdated: () => void): RemoteStore {
  return new Remote(session, onoutdated)
}

/** Whether the API said the save is not in the account, not just that it can't be read. */
export const isGone = (error: unknown): boolean =>
  isStorageError(error) && error.cause === 'not_found'

interface Reply {
  readonly status: number
  readonly headers: Headers
  /** `undefined` when there is none, or it is not JSON. */
  readonly body: unknown
}

/** An operation's reading of a reply, or `undefined` for one it doesn't expect. */
type Read<T> = (reply: Reply) => T | undefined

type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly error: Error
      readonly retry: boolean
      readonly timedOut?: boolean
    }

class Remote implements RemoteStore {
  #called = false

  constructor(
    private readonly session: ApiSession,
    private readonly onoutdated: () => void,
  ) {}

  listSaves(backOff?: readonly number[]): Promise<SaveSummary[]> {
    const summaries = saveSummarySchema.array()
    const read = ({ body }: Reply) => parsed(summaries, body)
    return this.#call('/v1/saves', { method: 'GET' }, read, backOff)
  }

  /** A missing save rejects with `unavailable`, as the local store's does, and `isGone`. */
  loadSave(saveId: string): Promise<LoadedSave> {
    return this.#call(savePath(saveId), { method: 'GET' }, ({ headers, body }) => {
      const loaded = parsed(loadedSaveSchema, body)
      return loaded && { ...loaded, revision: revisionIn(headers) ?? loaded.revision }
    })
  }

  createSave(
    document: SaveBundle,
    batchId: string,
    backOff?: readonly number[],
  ): Promise<BatchResult> {
    const init = send('POST', { batch_id: batchId, document })
    return this.#call('/v1/saves', init, ({ body }) => parsed(batchResultSchema, body), backOff)
  }

  deleteSave(saveId: string, revision: Revision): Promise<DeleteSaveResult> {
    const init = { method: 'DELETE', headers: { 'If-Match': etag(revision) } }
    return this.#call(savePath(saveId), init, (reply): DeleteSaveResult | undefined =>
      reply.status === 204 || isNotFound(reply)
        ? { outcome: 'deleted' }
        : parsed(deleteSaveConflictSchema, reply.body),
    )
  }

  async setActiveSave(saveId: string): Promise<void> {
    await this.#call('/v1/active-save', send('PUT', { save_id: saveId }), isDone)
  }

  /** One attempt: the next focus asks again. A `HEAD` has only its status to go by. */
  isCurrent(saveId: string, revision: Revision): Promise<boolean> {
    const init = { method: 'HEAD', headers: { 'If-None-Match': etag(revision) } }
    const read = ({ status }: Reply) =>
      status === 304 ? true : status === 200 || status === 404 ? false : undefined
    return this.#call(savePath(saveId), init, read, [])
  }

  applyBatch(saveId: string, batch: Batch): Promise<BatchResult> {
    return this.#call(
      `${savePath(saveId)}/batches`,
      send('POST', batch),
      (reply): BatchResult | undefined =>
        isNotFound(reply)
          ? {
              outcome: 'conflict',
              batch_id: batch.batch_id,
              revision: 0,
              rows: [{ reason: 'gone', entity: 'save', id: saveId }],
            }
          : parsed(batchResultSchema, reply.body),
    )
  }

  getSnapshot(saveId: string): Promise<Snapshot | null> {
    const snapshot = snapshotSchema.nullable()
    return this.#call(`${savePath(saveId)}/snapshot`, { method: 'GET' }, (reply) =>
      isNotFound(reply) ? null : parsed(snapshot, reply.body),
    )
  }

  async checkCapacity(document: SaveBundle): Promise<void> {
    const bytes = new TextEncoder().encode(JSON.stringify(document)).length
    await this.#call('/v1/capacity-check', send('POST', { bytes }), isDone)
  }

  /**
   * One operation: the same request until it is answered, or until its retries
   * run out. Resending a write is safe, since it carries the same batch key or
   * is harmless to repeat (server ADR 0009).
   */
  async #call<T>(
    path: string,
    init: RequestInit,
    read: Read<T>,
    backOff: readonly number[] = BACK_OFF_MS,
  ): Promise<T> {
    const timeout = this.#called ? TIMEOUT_MS : FIRST_CALL_TIMEOUT_MS
    this.#called = true
    let timeouts = 0
    for (let retries = 0; ; retries++) {
      const attempt = await this.#attempt(path, init, read, timeout)
      if (attempt.ok) {
        return attempt.value
      }
      if (attempt.timedOut) {
        timeouts++
      }
      if (!attempt.retry || retries === backOff.length || timeouts === MAX_TIMEOUTS) {
        if (isStorageError(attempt.error) && attempt.error.kind === 'outdated') {
          this.onoutdated()
        }
        throw attempt.error
      }
      await new Promise((resolve) => setTimeout(resolve, backOff[retries]))
    }
  }

  async #attempt<T>(
    path: string,
    init: RequestInit,
    read: Read<T>,
    timeout: number,
  ): Promise<Attempt<T>> {
    const headers = new Headers(init.headers)
    headers.set(WIRE_HEADER, String(WIRE_VERSION))
    const giveUp = new AbortController()
    const { signal } = giveUp
    const timer = setTimeout(() => giveUp.abort(), timeout)
    // The session may wait on a token refresh, which doesn't watch the signal.
    // Its request, sent late, is aborted at once.
    const timedOut = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
    })
    try {
      const reply = await Promise.race([this.#ask(path, { ...init, headers, signal }), timedOut])
      const value = read(reply)
      return value === undefined ? refused(reply) : { ok: true, value }
    } catch (cause) {
      if (isUnauthenticated(cause)) {
        const error = new StorageError('unauthenticated', 'the session is over', { cause })
        return { ok: false, error, retry: false }
      }
      const error = new StorageError('unavailable', 'the API could not be reached', { cause })
      return { ok: false, error, retry: true, timedOut: signal.aborted }
    } finally {
      clearTimeout(timer)
    }
  }

  async #ask(path: string, init: RequestInit): Promise<Reply> {
    const response = await this.session.fetch(path, init)
    const { status, headers } = response
    return { status, headers, body: json(await response.text()) }
  }
}

const savePath = (saveId: string) => `/v1/saves/${encodeURIComponent(saveId)}`

const send = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

function json(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** `body` as the schema reads it, or `undefined`. */
function parsed<T>(
  schema: { safeParse(body: unknown): { success: true; data: T } | { success: false } },
  body: unknown,
): T | undefined {
  const result = schema.safeParse(body)
  return result.success ? result.data : undefined
}

const etag = (revision: Revision) => `"${revision}"`

/** A proxy that compresses the response weakens its tag to `W/"7"`. */
function revisionIn(headers: Headers): Revision | undefined {
  const tag = /^(?:W\/)?"(\d+)"$/.exec(headers.get('ETag') ?? '')
  return tag === null ? undefined : Number(tag[1])
}

const kindOf = ({ body }: Reply): ApiErrorKind | undefined =>
  parsed(errorEnvelopeSchema, body)?.error.kind

/** The API's own 404. One without its envelope is a proxy's, and says nothing. */
const isNotFound = (reply: Reply) => kindOf(reply) === 'not_found'

const isDone = ({ status }: Reply) => (status === 204 ? true : undefined)

/**
 * A reply that is not the operation's answer (server ADR 0009 §2). The kind
 * decides. Without an envelope it is not the API's own answer, so it is
 * `unavailable`, except a `426` to a `HEAD`, which has no body to carry one.
 */
function refused(reply: Reply): Attempt<never> {
  const fail = (error: Error, retry = false) => ({ ok: false, error, retry }) as const
  const envelope = parsed(errorEnvelopeSchema, reply.body)
  if (envelope === undefined) {
    const message = `the API answered ${reply.status}`
    return reply.status === 426
      ? fail(new StorageError('outdated', message))
      : fail(new StorageError('unavailable', message), true)
  }
  const { kind, message, reason, scope } = envelope.error
  switch (kind) {
    case 'key_reused':
    case 'malformed':
    case 'precondition_required':
      // A bug in this client, which no retry or reload fixes (server ADR 0032).
      return fail(new Error(`the API refused as ${kind}: ${message}`))
    case 'not_found':
      return fail(new StorageError('unavailable', message, { cause: kind }))
    case 'full':
      // A body over the limit names no reason; it is one of bytes (server ADR 0022 §4).
      return fail(
        new StorageError(kind, message, { reason: reply.status === 413 ? 'bytes' : reason }),
      )
    case 'rate_limited': {
      // Never retried here: the wait can be a day (server ADR 0023 §7).
      const retryAfter = Number(reply.headers.get('Retry-After')) || undefined
      return fail(new StorageError(kind, message, { reason, scope, retryAfter }))
    }
    default:
      return fail(new StorageError(kind, message), kind === 'unavailable')
  }
}
