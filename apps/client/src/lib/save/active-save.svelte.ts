// The active save (ADR 0009 §2): one instance, exported once and never
// reassigned. It holds the loaded save in `$state`, and owns the mode, the
// selector, the write queue, optimistic edits, reloads and the `isCurrent`
// checks. Routes load nothing: every screen is a view of `current`.
import {
  isStorageError,
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
  type ConflictRow,
  type LoadedSave,
  type Rejection,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type Snapshot,
  type StorageErrorKind,
  type WagePeriod,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { depthRisk, formationSlice, type Finding } from '#lib/depth-risk/depth-risk.ts'
import { registration, type Registration } from '#lib/registration/registration.ts'
import { undoLabel } from '#lib/season/undo.ts'
import { squadSlice, squadStats, type SquadStats } from '#lib/squad-stats/squad-stats.ts'
import { exportSave, type SaveFile } from './save-file'
import { selectStore, type Selection } from '#lib/storage/selector.ts'
import {
  WriteQueue,
  applyEdits,
  checkEdits,
  rowIn,
  type Edit,
  type QueueStatus,
  type ReloadReason,
} from './write-queue'

/**
 * The shell's states (ADR 0009 §8). `checking` is account mode's, from
 * ticket 32. `outdated` is a blocking overlay that can come from any state.
 */
export type ShellStatus = 'booting' | 'blocked' | 'checking' | 'empty' | 'ready' | 'outdated'

/** Why the last change was not saved, until the user dismisses it. */
export type NotSaved = Exclude<ReloadReason, 'stale'>

/**
 * `reloading` refuses an edit made while the save is being reloaded: it would
 * apply to the copy about to be replaced (ADR 0009 Consequences).
 */
export type EditResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'invalid'; readonly rejections: readonly Rejection[] }
  | { readonly ok: false; readonly reason: 'reloading' }

export type CreateResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'invalid'; readonly rejections: readonly Rejection[] }
  | { readonly ok: false; readonly reason: 'conflict' | StorageErrorKind }

/**
 * How an import's commit ended (ADR 0014 §8). The review survives every
 * outcome but `applied`.
 */
export type ImportOutcome =
  | { readonly outcome: 'applied' }
  | { readonly outcome: 'conflict'; readonly rows: readonly ConflictRow[] }
  | { readonly outcome: 'invalid'; readonly rejections: readonly Rejection[] }
  | { readonly outcome: StorageErrorKind }

/** The part of the browser's `StorageManager` that asks for persistent storage. */
export interface PersistentStorage {
  persisted(): Promise<boolean>
  persist(): Promise<boolean>
}

/** Why a replace lost the old save without storing the new one. */
export type ReplaceFailure = Extract<CreateResult, { ok: false }>['reason']

export interface ActiveSaveOptions {
  readonly select?: () => Promise<Selection>
  /** `navigator.storage` by default; `null` where the browser has none. */
  readonly storage?: PersistentStorage | null
}

export class ActiveSave {
  status: ShellStatus = $state('booting')
  current: LoadedSave | null = $state(null)
  /** What the queue is doing, for the header's saving indicator. */
  saving: QueueStatus = $state('idle')
  notSaved: NotSaved | null = $state(null)
  /** A reload or a replace is swapping `current`; edits wait until it is done. */
  reloading = $state(false)
  /**
   * The browser refused persistent storage, so it may clear the save: the
   * shell nudges the user to export a backup (ADR 0003 §7).
   */
  backupNudge = $state(false)
  /**
   * A replace deleted the old save but could not store the new one, and why.
   * Setup says so, since that is where the empty shell goes next. Cleared
   * when a save is loaded.
   */
  replaceFailed: ReplaceFailure | null = $state(null)
  /**
   * The save's one Advance Season undo record (ADR 0004 §6), as the store
   * last held it: read with the save, stored or consumed by an applied batch.
   */
  snapshot: Snapshot | null = $state(null)

  readonly activeClub = $derived.by(() => {
    const doc = this.current?.document
    return doc?.clubs.find((club) => club.id === doc.save.active_club_id) ?? null
  })

  readonly activeSeason = $derived.by(() => {
    const club = this.activeClub
    return this.current?.document.seasons.find((s) => s.id === club?.active_season_id) ?? null
  })

  /** A new wage's period: the active season's budget period, else per week (ADR 0006, FE 02). */
  readonly wagePeriod: WagePeriod = $derived(this.activeSeason?.wage_budget_period ?? 'per_week')

  readonly activeFormation = $derived.by(() => {
    const club = this.activeClub
    return this.current?.document.formations.find((f) => f.id === club?.active_formation_id) ?? null
  })

  /**
   * "2027/28" while the undo exists and is the active club's, for
   * *Undo Advance Season: …* (ADR 0009 §12). Read from the live rows, so a
   * rename shows; `null` once moot.
   */
  readonly undoLabel = $derived.by((): string | null => {
    const club = this.activeClub
    if (club === null || this.snapshot?.club_id !== club.id) {
      return null
    }
    return undoLabel(this.current!.document, this.snapshot)
  })

  /**
   * Depth risk over the active formation (ADR 0012 §§8–9), for summaries
   * outside the chart. None without an active formation.
   */
  readonly depthRisk = $derived.by((): Finding[] => {
    const formation = this.activeFormation
    return formation === null ? [] : depthRisk(formationSlice(this.current!.document, formation.id))
  })

  /**
   * The registration counter over the active club's players and the active
   * season (ADR 0021 §3), or `null` with nothing to measure against.
   */
  readonly registration = $derived.by((): Registration | null => {
    const club = this.activeClub
    const season = this.activeSeason
    if (club === null || season === null) {
      return null
    }
    const players = this.current!.document.players.filter((p) => p.club_id === club.id)
    return registration(players, season)
  })

  /**
   * The active club's squad statistics (ADR 0018 §1): one full recompute over
   * the live document, or `null` with no club.
   */
  readonly squadStats = $derived.by((): SquadStats | null => {
    const club = this.activeClub
    return club === null ? null : squadStats(squadSlice(this.current!.document, club.id))
  })

  mode: Selection['mode'] | null = null
  #store: SaveStore | null = null
  #queue: WriteQueue | null = null
  #booted: Promise<void> | null = null
  readonly #select: () => Promise<Selection>
  readonly #storage: PersistentStorage | null | undefined
  #persistenceAsked = false

  constructor(options: ActiveSaveOptions = {}) {
    this.#select = options.select ?? (() => selectStore())
    this.#storage = options.storage !== undefined ? options.storage : navigator.storage
  }

  /** Open storage and load the save, once (ADR 0009 §8). */
  boot(): Promise<void> {
    this.#booted ??= this.#boot()
    return this.#booted
  }

  async #boot(): Promise<void> {
    let selection: Selection
    try {
      selection = await this.#select()
    } catch (error) {
      this.#fail(error)
      return
    }
    this.mode = selection.mode
    this.#store = selection.store
    if (selection.saveId === null) {
      this.status = 'empty'
      return
    }
    try {
      await this.#adopt(await this.#storeSet.loadSave(selection.saveId))
    } catch (error) {
      this.#fail(error)
    }
  }

  /**
   * Replace `current` with the stored save. Nothing is queued by now, and
   * edits are refused until it is done, so none is lost to the swap.
   */
  async #reopen(saveId: string): Promise<void> {
    this.reloading = true
    try {
      await this.#adopt(await this.#storeSet.loadSave(saveId))
    } catch (error) {
      await this.#recover(saveId, error)
    } finally {
      this.reloading = false
    }
  }

  /**
   * A reload failed. Storage opened at boot, so this is not the blocking
   * screen's case (ADR 0003 §5). Most often another tab deleted or replaced
   * the save (ADR 0009 §11): go where boot would go now.
   */
  async #recover(saveId: string, error: unknown): Promise<void> {
    if (isStorageError(error) && error.kind === 'outdated') {
      this.status = 'outdated'
      return
    }
    let saves
    try {
      saves = await this.#storeSet.listSaves()
    } catch {
      // Nothing can be told: keep the copy, and the next write or focus check
      // tries the store again.
      return
    }
    if (saves.length === 0) {
      this.current = null
      this.#queue = null
      this.status = 'empty'
      return
    }
    const other = saves.find((save) => save.id !== saveId)
    if (other === undefined) {
      // The save is still there but would not load: keep the copy.
      return
    }
    try {
      await this.#adopt(await this.#storeSet.loadSave(other.id))
    } catch {
      // As above: keep the copy.
    }
  }

  /** Take a loaded save, with its undo record, as `current`. */
  async #adopt(loaded: LoadedSave): Promise<void> {
    const store = this.#storeSet
    let snapshot: Snapshot | null = null
    try {
      snapshot = await store.getSnapshot(loaded.document.save.id)
    } catch {
      // An undo that can't be read is not offered; the next load asks again.
    }
    this.current = loaded
    this.snapshot = snapshot
    this.replaceFailed = null
    this.#queue = new WriteQueue(store, loaded.document.save.id, {
      document: () => this.#plain(),
      revision: () => this.#loaded.revision,
      stamp: (versions, revision) => this.#stamp(versions, revision),
      reload: (reason) => this.#reload(reason),
      outdated: () => (this.status = 'outdated'),
      status: (status) => (this.saving = status),
      snapshot: () => this.snapshot,
      snapshotChanged: (snapshot) => (this.snapshot = snapshot),
    })
    this.status = 'ready'
  }

  #fail(error: unknown): void {
    this.status = isStorageError(error) && error.kind === 'outdated' ? 'outdated' : 'blocked'
  }

  /**
   * First-run setup: the save, its club and its season in one `createSave`,
   * then load it (ADR 0009 §7).
   */
  async createSave(bundle: SaveBundle): Promise<CreateResult> {
    await this.boot()
    if (this.#store === null) {
      return { ok: false, reason: this.status === 'outdated' ? 'outdated' : 'unavailable' }
    }
    const store = this.#store
    try {
      const result = await store.createSave(bundle, crypto.randomUUID())
      if (result.outcome === 'invalid') {
        return { ok: false, reason: 'invalid', rejections: result.rejections }
      }
      if (result.outcome === 'conflict') {
        return { ok: false, reason: 'conflict' }
      }
      await this.#adopt(await store.loadSave(bundle.save.id))
      return { ok: true }
    } catch (error) {
      if (isStorageError(error)) {
        return { ok: false, reason: error.kind }
      }
      throw error
    }
  }

  /**
   * Local mode holds one save, so a new or imported save replaces it
   * (ADR 0009 §10) once the user has confirmed. Queued writes land first; then
   * the save and its snapshot are deleted at the revision they reached, and
   * the new save is created. A save changed elsewhere in between is left as it
   * is (`conflict`). Edits are refused until it is done.
   */
  async replaceSave(bundle: SaveBundle): Promise<CreateResult> {
    await this.boot()
    if (this.current === null) {
      return this.createSave(bundle)
    }
    await this.settled()
    this.reloading = true
    let created: CreateResult
    try {
      const loaded = this.#loaded
      const deleted = await this.#storeSet.deleteSave(loaded.document.save.id, loaded.revision)
      if (deleted.outcome === 'conflict') {
        return { ok: false, reason: 'conflict' }
      }
      // Still reloading: an edit before the new save loads would land on the old one.
      created = await this.createSave(bundle)
    } catch (error) {
      if (isStorageError(error)) {
        return { ok: false, reason: error.kind }
      }
      throw error
    } finally {
      this.reloading = false
    }
    if (!created.ok) {
      // The old save is gone and the new one was not stored: start over.
      this.replaceFailed = created.reason
      this.current = null
      this.#queue = null
      this.status = 'empty'
    }
    return created
  }

  /** The loaded save as a JSON export file (ADR 0017), as it stands in memory. */
  // A moment to stamp the file with, not state: nothing reacts to it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  toFile(now: Date = new Date()): SaveFile {
    if (this.current === null) {
      throw new Error('no save is loaded')
    }
    return exportSave(this.#plain(), now)
  }

  /**
   * One user action: validated, applied to `current` at once, then queued
   * (ADR 0002 §4). An invalid action changes nothing.
   */
  edit(edits: readonly Edit[]): EditResult {
    const queue = this.#requireQueue()
    if (this.reloading) {
      return { ok: false, reason: 'reloading' }
    }
    const before = this.#plain()
    const rejections = checkEdits(before, edits)
    if (rejections.length > 0) {
      return { ok: false, reason: 'invalid', rejections }
    }
    this.#loaded.document = applyEdits(before, edits)
    this.notSaved = null
    queue.enqueue(before, edits)
    void this.#askPersistence()
    return { ok: true }
  }

  /**
   * The save once queued writes have landed, for building Advance Season or
   * its undo (ADR 0004 §5): every row then carries the version the store
   * holds, so the batch can be built before its confirm step and sent as it is.
   */
  async settledDocument(): Promise<SaveBundle> {
    this.#requireQueue()
    await this.settled()
    return this.#plain()
  }

  /**
   * Send a batch built over `settledDocument()` — Advance Season or its undo —
   * as one user action: validated, applied to `current` at once, then sent as
   * it is, snapshot and all. The snapshot changes once the store applies it.
   */
  commit(batch: Batch): EditResult {
    const queue = this.#requireQueue()
    if (this.reloading) {
      return { ok: false, reason: 'reloading' }
    }
    const before = this.#plain()
    const edits = batch.writes.map((write): Edit =>
      write.op === 'delete'
        ? { op: 'delete', entity: write.entity, id: write.id }
        : ({ op: write.op, entity: write.entity, row: write.row } as Edit),
    )
    const after = applyEdits(before, edits)
    const parsed = validateBatch(batch)
    const rejections = parsed.ok ? validateSaveAfterBatch(parsed.value, after) : parsed.rejections
    if (rejections.length > 0) {
      return { ok: false, reason: 'invalid', rejections }
    }
    this.#loaded.document = after
    this.notSaved = null
    queue.send(batch)
    void this.#askPersistence()
    return { ok: true }
  }

  /**
   * An import's commit (ADR 0014 §8), which is never optimistic: queued
   * writes land first, then `batch` is sent and waited on, with edits refused
   * meanwhile. An applied or conflicting batch reloads the save, so the review
   * recomputes against what the store holds. Retrying a batch that was not
   * judged, as after `unavailable`, means calling this again with the same
   * `batch`, so its `batch_id` is the same (server ADR 0006).
   */
  async importBatch(batch: Batch): Promise<ImportOutcome> {
    this.#requireQueue()
    await this.settled()
    if (this.#queueSet.busy) {
      // An earlier change is held: it goes first, or the import waits too.
      this.#queueSet.retry()
      await this.settled()
      if (this.#queueSet.busy) {
        return { outcome: 'unavailable' }
      }
    }
    const saveId = this.#loaded.document.save.id
    this.reloading = true
    this.saving = 'saving'
    let result
    try {
      result = await this.#storeSet.applyBatch(saveId, batch)
    } catch (error) {
      if (!isStorageError(error)) {
        throw error
      }
      if (error.kind === 'outdated') {
        this.status = 'outdated'
      }
      return { outcome: error.kind }
    } finally {
      this.reloading = false
      this.saving = 'idle'
    }
    if (result.outcome === 'invalid') {
      return { outcome: 'invalid', rejections: result.rejections }
    }
    this.notSaved = null
    await this.#reopen(saveId)
    void this.#askPersistence()
    return result.outcome === 'applied'
      ? { outcome: 'applied' }
      : { outcome: 'conflict', rows: result.rows }
  }

  dismissBackupNudge(): void {
    this.backupNudge = false
  }

  /**
   * After meaningful work — the first edit since the save was opened — ask
   * the browser to keep this site's storage (ADR 0003 §7). Never at creation:
   * Firefox answers with a permission prompt. Account saves live on the
   * server, so account mode (ticket 32) should skip this.
   */
  async #askPersistence(): Promise<void> {
    const storage = this.#storage
    if (this.#persistenceAsked || storage == null) {
      return
    }
    this.#persistenceAsked = true
    try {
      if (!(await storage.persisted())) {
        this.backupNudge = !(await storage.persist())
      }
    } catch {
      // An unanswered request proves nothing either way: no nudge.
    }
  }

  /** Resend a batch held after `unavailable`. */
  retry(): void {
    this.#queue?.retry()
  }

  /** Resolves once queued writes are stored, refused or held. */
  settled(): Promise<void> {
    return this.#queue?.settled() ?? Promise.resolve()
  }

  dismissNotSaved(): void {
    this.notSaved = null
  }

  /**
   * The cheap staleness check on focus and visibility (ADR 0003 §10). With
   * writes queued, the queue converges through `conflict` instead.
   */
  async checkCurrent(): Promise<void> {
    if (this.status !== 'ready' || this.reloading || this.#queueSet.busy) {
      return
    }
    const current = this.#loaded
    const saveId = current.document.save.id
    try {
      if (await this.#storeSet.isCurrent(saveId, current.revision)) {
        return
      }
    } catch {
      // A failed check proves nothing; the next focus asks again.
      return
    }
    if (!this.#queueSet.busy) {
      await this.#reopen(saveId)
    }
  }

  /** Check on `focus` and `visibilitychange`. Returns the cleanup. */
  watch(win: Window = window): () => void {
    const check = () => {
      if (win.document.visibilityState === 'visible') {
        void this.checkCurrent()
      }
    }
    win.addEventListener('focus', check)
    win.document.addEventListener('visibilitychange', check)
    return () => {
      win.removeEventListener('focus', check)
      win.document.removeEventListener('visibilitychange', check)
    }
  }

  async #reload(reason: ReloadReason): Promise<void> {
    if (reason !== 'stale') {
      this.notSaved = reason
    }
    await this.#reopen(this.#loaded.document.save.id)
  }

  #stamp(versions: readonly WrittenVersion[], revision: Revision): void {
    const current = this.#loaded
    for (const { entity, id, version } of versions) {
      const row = rowIn(current.document, entity, id) as { version?: number } | undefined
      if (row !== undefined) {
        row.version = version
      }
    }
    current.revision = revision
  }

  /** A JSON-plain copy of the in-memory save (ADR 0002 §6). */
  #plain(): SaveBundle {
    return $state.snapshot(this.#loaded.document) as SaveBundle
  }

  /** Set before the first load and never cleared. */
  get #storeSet(): SaveStore {
    return this.#store as SaveStore
  }

  /** Set with `current`; only read while a save is ready. */
  get #queueSet(): WriteQueue {
    return this.#queue as WriteQueue
  }

  /** Only read while a save is loaded. */
  get #loaded(): LoadedSave {
    return this.current as LoadedSave
  }

  #requireQueue(): WriteQueue {
    if (this.#queue === null) {
      throw new Error('no save is loaded')
    }
    return this.#queue
  }
}

export function createActiveSave(options?: ActiveSaveOptions): ActiveSave {
  return new ActiveSave(options)
}

/** The one active save. */
export const activeSave = createActiveSave()
