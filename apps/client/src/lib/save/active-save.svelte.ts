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
  type SaveSummary,
  type Snapshot,
  type StorageErrorKind,
  type WagePeriod,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { untrack } from 'svelte'
import { session } from '#lib/auth/session.svelte.ts'
import { depthRisk, formationSlice, type Finding } from '#lib/depth-risk/depth-risk.ts'
import { registration, type Registration } from '#lib/registration/registration.ts'
import { undoLabel } from '#lib/season/undo.ts'
import { squadSlice, squadStats, type SquadStats } from '#lib/squad-stats/squad-stats.ts'
import { KeptChanges } from './kept-changes.svelte.ts'
import { exportSave, type SaveFile } from './save-file'
import {
  openLocalStore,
  type LocalStore,
  type PendingWrites,
  type UnsentWrites,
} from '#lib/storage/local.ts'
import { isGone, openRemoteStore, type RemoteStore } from '#lib/storage/remote.ts'
import { nextSave, selectStore, type SelectRequest, type Selection } from '#lib/storage/selector.ts'
import { freeName } from './free-name'
import { refusalOf, storedRefusal, type Refusal } from './refusal'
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
 * The shell's states (ADR 0009 §8). `checking` waits on the account, and stays
 * while it can't be reached. `outdated` is a blocking overlay that can come
 * from any state.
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

/** `unsaved`: an account save is open, and its last changes can't be stored. */
export type CreateResult =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly reason: 'invalid'
      readonly rejections: readonly Rejection[]
      readonly refusal?: undefined
    }
  | {
      readonly ok: false
      readonly reason: 'conflict' | 'unsaved' | StorageErrorKind
      /** The account's refusal in words, where it gave a reason. */
      readonly refusal?: Refusal
    }

/** How opening another account save ended (ADR 0031 §5). */
export type OpenOutcome =
  | { readonly outcome: 'opened' }
  /** The open save's last changes can't be stored. */
  | { readonly outcome: 'unsaved' }
  /** It is no longer in the account. */
  | { readonly outcome: 'deleted' }
  | { readonly outcome: 'failed'; readonly refusal: Refusal | null }

/** How deleting the open save ended (ADR 0031 §2). */
export type DeleteOutcome =
  | { readonly outcome: 'deleted' }
  /** It had changed elsewhere, and has been reloaded. */
  | { readonly outcome: 'changed' }
  /** It may or may not have been deleted. */
  | { readonly outcome: 'unconfirmed'; readonly refusal: Refusal | null }

/**
 * How an import's commit ended (ADR 0014 §8). The review survives every
 * outcome but `applied`.
 */
export type ImportOutcome =
  | { readonly outcome: 'applied' }
  | { readonly outcome: 'conflict'; readonly rows: readonly ConflictRow[] }
  | { readonly outcome: 'invalid'; readonly rejections: readonly Rejection[] }
  | { readonly outcome: StorageErrorKind; readonly refusal?: Refusal }

/** The part of the browser's `StorageManager` that asks for persistent storage. */
export interface PersistentStorage {
  persisted(): Promise<boolean>
  persist(): Promise<boolean>
}

/** Why a replace lost the old save without storing the new one. */
export type ReplaceFailure = Extract<CreateResult, { ok: false }>['reason']

export interface ActiveSaveOptions {
  readonly select?: (request: SelectRequest) => Promise<Selection>
  readonly account?: RemoteStore
  /** `navigator.storage` by default; `null` where the browser has none. */
  readonly storage?: PersistentStorage | null
  readonly openLocal?: () => Promise<LocalStore>
}

/** How often a stash looks for its turn. It seldom has to wait at all. */
const REPLAY_WAIT_MS = 250

export class ActiveSave {
  status: ShellStatus = $state('booting')
  current: LoadedSave | null = $state(null)
  /** What the queue is doing, for the header's saving indicator. */
  saving: QueueStatus = $state('idle')
  /** Why the account refused the held batch, where it gave a reason. */
  heldBy: Refusal | null = $state(null)
  notSaved: NotSaved | null = $state(null)
  /** `notSaved` is about changes kept from an ended session, not only the last one. */
  notSavedKept = $state(false)
  /** Unsent changes kept past the end of a session (ADR 0025 §4). */
  readonly kept: KeptChanges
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
  /** `checking` ended with no answer: the page offers Retry (ADR 0025 §5). */
  cantReach = $state(false)
  /** Why the account refused to open, where it gave a reason. */
  refusal: Refusal | null = $state(null)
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

  mode: Selection['mode'] | null = $state(null)
  /** The account's saves, whichever mode the open save is in. */
  readonly account: RemoteStore
  /** Where the open save is stored, when only this browser has it. */
  browser: LocalStore | null = null
  #local: Promise<LocalStore> | null = null
  #store: SaveStore | null = null
  #queue: WriteQueue | null = null
  /** Whose account the open save is in. The session forgets as it ends. */
  #userId: string | null = null
  /** The stash the queue's contents belong to: the one being replayed, or this expiry's. */
  #stashId: string | null = null
  /** Aborted when the queue is replaced or its replay is over, which lets another tab replay. */
  #replaying = new AbortController()
  #booted: Promise<void> | null = null
  #last: Promise<unknown> = Promise.resolve()
  readonly #select: (request: SelectRequest) => Promise<Selection>
  readonly #storage: PersistentStorage | null | undefined
  #persistenceAsked = false

  constructor(options: ActiveSaveOptions = {}) {
    this.account = options.account ?? openRemoteStore(session, () => (this.status = 'outdated'))
    // One connection, however often it is asked for.
    const openLocal = options.openLocal ?? openLocalStore
    const local = () => (this.#local ??= openLocal())
    this.kept = new KeptChanges(local)
    this.#select =
      options.select ??
      ((request) =>
        selectStore({
          ...request,
          account: this.account,
          openLocal: local,
        }))
    this.#storage = options.storage !== undefined ? options.storage : navigator.storage
  }

  /**
   * Run what may change which save is open after any other that may, so that
   * the last to be asked for wins, never the last to be answered.
   */
  #alone<T>(run: () => Promise<T>): Promise<T> {
    const result = this.#last.then(run)
    this.#last = result.catch(() => {})
    return result
  }

  /** Open storage and load the save, once (ADR 0009 §8). */
  boot(): Promise<void> {
    this.#booted ??= this.#open()
    return this.#booted
  }

  /** Ask the account again, after `cantReach`. */
  retryAccount(): Promise<void> {
    this.#booted = this.#open()
    return this.#booted
  }

  /**
   * This browser alone, from `cantReach` or once the session is over. An open
   * account save goes, with whatever it had not sent, kept in a stash or not.
   * Other stashes stay (ADR 0025 §8). The signed-in hint is the session's
   * to clear.
   */
  continueWithoutAccount(): Promise<void> {
    this.#booted = this.#alone(async () => {
      await this.#queue?.stop()
      this.notSaved = null
      await this.#discardKept()
      await this.#open({ localOnly: true })
    })
    return this.#booted
  }

  /**
   * Run the selector and open what it picks. `inPlace` keeps the screen as it
   * is until the next save replaces the one on it.
   */
  async #open({ localOnly = false, inPlace = false } = {}): Promise<void> {
    this.cantReach = false
    this.refusal = null
    let asked = false
    const checking = () => {
      asked = true
      if (!inPlace) {
        this.status = 'checking'
      }
    }
    try {
      const selection = await this.#select({ checking, localOnly })
      this.mode = selection.mode
      this.#store = selection.store
      this.browser = selection.mode === 'local' ? selection.store : null
      if (selection.mode === 'account' && selection.orphans?.length) {
        await this.kept.orphaned(selection.orphans)
      }
      if (selection.saveId === null) {
        this.#close('empty')
        return
      }
      await this.#adopt(await selection.store.loadSave(selection.saveId))
      if (selection.mode === 'account' && selection.resumes) {
        this.#markActive(selection.saveId)
      }
    } catch (error) {
      if (asked) {
        await this.#accountFailed(error)
      } else {
        this.#fail(error)
      }
    }
  }

  /** The account gave no save to open, and not because it has none. */
  async #accountFailed(error: unknown): Promise<void> {
    const kind = isStorageError(error) ? error.kind : null
    const refusal = refusalOf(error)
    if (kind === 'outdated') {
      this.status = 'outdated'
    } else if (
      kind === 'unauthenticated' ||
      (isStorageError(error) && error.reason === 'new_account')
    ) {
      // The session is over, or this user has no account yet (server ADR 0023 §2).
      await this.#open({ localOnly: true })
      this.refusal = refusal
    } else {
      this.#close('checking')
      this.cantReach = true
      this.refusal = refusal
    }
  }

  /** Leave no save open. */
  #close(status: 'empty' | 'checking'): void {
    this.current = null
    this.snapshot = null
    this.#useQueue(null)
    this.saving = 'idle'
    this.heldBy = null
    this.status = status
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
   * screen's case (ADR 0003 §5). Most often another tab or device deleted or
   * replaced the save (ADR 0009 §11): go where boot would go now.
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
    if (this.mode === 'account') {
      await this.#reconcileKept(saves)
    }
    if (saves.some((save) => save.id === saveId)) {
      // The save is still there but would not load: keep the copy.
      return
    }
    const other = nextSave(saves)
    if (other === undefined) {
      if (this.browser !== null) {
        // Another tab may have uploaded it: the selector looks in the account.
        await this.#open()
        return
      }
      this.#close('empty')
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
    this.saving = 'idle'
    this.heldBy = null
    const queue = new WriteQueue(store, loaded.document.save.id, {
      document: () => this.#plain(),
      revision: () => this.#loaded.revision,
      stamp: (versions, revision) => this.#stamp(versions, revision),
      reload: (reason, replaying) => this.#reload(reason, replaying),
      replayed: () => this.#replayed(),
      outdated: () => (this.status = 'outdated'),
      status: (status, error) => {
        this.saving = status
        this.heldBy = refusalOf(error)
      },
      snapshot: () => this.snapshot,
      snapshotChanged: (snapshot) => (this.snapshot = snapshot),
    })
    this.#useQueue(queue)
    this.status = 'ready'
    if (this.mode === 'account' && session.status.kind === 'signed-in') {
      this.#userId = session.status.userId
      void this.#replay(queue, this.#userId, loaded.document.save.id)
    }
  }

  #useQueue(queue: WriteQueue | null): void {
    this.#replaying.abort()
    this.#replaying = new AbortController()
    this.#stashId = null
    this.#queue = queue
  }

  /**
   * Send the oldest stash for the save that has just opened (ADR 0025 §4). The
   * save is reloaded after it, which comes here again for the next. The lock is
   * held until the stash is dropped or the save closes, so no other tab sends it.
   */
  async #replay(queue: WriteQueue, userId: string, saveId: string): Promise<void> {
    const { signal } = this.#replaying
    await navigator.locks.request(`fmsp.replay:${saveId}`, async () => {
      if (signal.aborted) {
        return
      }
      const stash = await this.kept.oldest(userId, saveId)
      const over = () => stash === undefined || signal.aborted || session.expired
      while (!over() && (queue.busy || this.reloading)) {
        // A change the store won't take yet, an import or a reload is ahead of it.
        await new Promise((resolve) => setTimeout(resolve, REPLAY_WAIT_MS))
      }
      if (stash === undefined || over()) {
        return
      }
      this.#stashId = stash.id
      this.#show(stash)
      queue.replay(stash)
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    })
  }

  /**
   * Show a stash's changes before the store has them. Any that no longer fit
   * the save are left out: the store will refuse them too, or has them already.
   */
  #show({ in_flight, waiting, queued }: UnsentWrites): void {
    for (const batch of [...(in_flight === null ? [] : [in_flight]), ...waiting, ...queued]) {
      const before = this.#plain()
      const edits = editsOf(batch)
      const after = applyEdits(before, edits)
      if (checkEdits(before, edits, after).length > 0) {
        return
      }
      this.#loaded.document = after
    }
  }

  async #replayed(): Promise<void> {
    const id = this.#stashId!
    this.#stashId = null
    await this.kept.drop([id])
    this.#replaying.abort()
  }

  /**
   * Keep what is unsent as the session ends by itself, and otherwise look for
   * what an earlier one kept. The root layout runs it in an `$effect`.
   */
  followSession(): void {
    if (session.expired && this.mode === 'account') {
      untrack(() => this.#keepUnsent())
    } else if (session.status.kind === 'signed-in') {
      untrack(() => void this.kept.load())
    }
  }

  /** The account's saves are known, so changes kept for one that has gone are lost. */
  async #reconcileKept(saves: readonly SaveSummary[]): Promise<void> {
    if (session.status.kind === 'signed-in') {
      await this.kept.reconcile(session.status.userId, saves)
    }
  }

  /** One stash per expiry: a replay cut short is kept again in its own place. */
  #keepUnsent(): void {
    const unsent = this.#queue?.unsentWrites()
    if (!unsent || this.#userId === null) {
      return
    }
    this.#stashId ??= crypto.randomUUID()
    const { id: save_id, name: save_name } = this.#loaded.document.save
    // Plain, because a batch built by a screen may hold its state.
    const stash = $state.snapshot({
      id: this.#stashId,
      user_id: this.#userId,
      save_id,
      save_name,
      ...unsent,
    }) as PendingWrites
    const replaying = this.#replaying
    // This tab can send nothing more, so another may, once the stash is up to date.
    void this.kept.keep(stash).then(() => replaying.abort())
  }

  /** A field can still commit its change as *You've been signed out* takes the focus. */
  #keepIfOver(): void {
    if (session.expired) {
      this.#keepUnsent()
    }
  }

  /** The user agreed to lose what is unsent, so its stash goes too: this expiry's, or a held replay's. */
  async #discardKept(): Promise<void> {
    await this.kept.settled()
    if (this.#stashId !== null) {
      await this.kept.drop([this.#stashId])
    }
    this.kept.stored = false
  }

  #fail(error: unknown): void {
    this.status = isStorageError(error) && error.kind === 'outdated' ? 'outdated' : 'blocked'
  }

  /**
   * First-run setup: the save, its club and its season in one `createSave`,
   * then load it (ADR 0009 §7). In an account the new save joins the others,
   * so the open one's changes are stored first, as in a switch.
   */
  async createSave(bundle: SaveBundle): Promise<CreateResult> {
    await this.boot()
    return this.#alone(() => this.#add(bundle))
  }

  async #add(bundle: SaveBundle): Promise<CreateResult> {
    if (this.#store === null) {
      return { ok: false, reason: this.status === 'outdated' ? 'outdated' : 'unavailable' }
    }
    if (this.mode === 'local') {
      return this.#create(this.#store, bundle)
    }
    if (!(await this.#drain())) {
      return { ok: false, reason: 'unsaved' }
    }
    this.reloading = true
    try {
      await this.account.checkCapacity(bundle)
      return await this.#create(this.#store, bundle)
    } catch (error) {
      const result = refused(error)
      return result.reason === 'full' && (await this.#holds(bundle.save.id))
        ? { ...result, refusal: storedRefusal(bundle.save.name) }
        : result
    } finally {
      this.reloading = false
    }
  }

  /** Whether the account has this save, as far as it can say. */
  async #holds(saveId: string): Promise<boolean> {
    try {
      return (await this.account.listSaves()).some((save) => save.id === saveId)
    } catch {
      return false
    }
  }

  /**
   * An imported save (ADR 0017 §4). It replaces local mode's one save; in an
   * account it joins the others, under a name none of them has (ADR 0031 §3).
   */
  async importSave(bundle: SaveBundle): Promise<CreateResult> {
    await this.boot()
    if (this.mode !== 'account') {
      return this.replaceSave(bundle)
    }
    let taken: string[]
    try {
      taken = (await this.account.listSaves()).map((save) => save.name)
    } catch (error) {
      return refused(error)
    }
    const name = freeName(bundle.save.name, taken)
    return this.createSave({ ...bundle, save: { ...bundle.save, name } })
  }

  /** It decides only where the next visit starts, so a failure is ignored (ADR 0031 §5). */
  #markActive(saveId: string): void {
    this.account.setActiveSave(saveId).catch(() => {})
  }

  async #create(store: SaveStore, bundle: SaveBundle): Promise<CreateResult> {
    try {
      // Keyed by the save, so sending it again after a lost answer makes no second one.
      const result = await store.createSave(bundle, bundle.save.id)
      if (result.outcome === 'invalid') {
        return { ok: false, reason: 'invalid', rejections: result.rejections }
      }
      if (result.outcome === 'conflict') {
        return { ok: false, reason: 'conflict' }
      }
      if (this.mode === 'account') {
        // The API leaves it to us (server ADR 0010).
        this.#markActive(bundle.save.id)
        await this.#openCreated(bundle.save.id)
      } else {
        await this.#adopt(await store.loadSave(bundle.save.id))
      }
      return { ok: true }
    } catch (error) {
      return refused(error)
    }
  }

  /**
   * The account holds the new save by now, so one that won't load is no failed
   * create, which the user would repeat. Retry opens it, as the active save.
   */
  async #openCreated(saveId: string): Promise<void> {
    try {
      await this.#adopt(await this.account.loadSave(saveId))
    } catch (error) {
      await this.#accountFailed(error)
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
    return this.#alone(() => this.#replace(bundle))
  }

  async #replace(bundle: SaveBundle): Promise<CreateResult> {
    if (this.current === null) {
      return this.#add(bundle)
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
      created = await this.#add(bundle)
    } catch (error) {
      return refused(error)
    } finally {
      this.reloading = false
    }
    if (!created.ok) {
      // The old save is gone and the new one was not stored: start over.
      this.replaceFailed = created.reason
      this.#close('empty')
    }
    return created
  }

  /** The account's saves, once the open one's queued writes have landed. */
  async listSaves(): Promise<SaveSummary[]> {
    await this.settled()
    const saves = await this.account.listSaves()
    await this.#reconcileKept(saves)
    return saves
  }

  /** The save only this browser has. It needs no answer from the account. */
  async browserSave(): Promise<SaveSummary | null> {
    await this.settled()
    return this.mode === 'local' ? ((await this.#storeSet.listSaves())[0] ?? null) : null
  }

  /**
   * Switch to another account save (ADR 0031 §5): store the open one's
   * changes, load the other, then mark it active. Until it has loaded, nothing
   * has changed. `discard` drops changes that can't be stored instead.
   */
  openSave(saveId: string, { discard = false } = {}): Promise<OpenOutcome> {
    return this.#alone(() => this.#switch(saveId, discard))
  }

  async #switch(saveId: string, discard: boolean): Promise<OpenOutcome> {
    if (!discard && !(await this.#drain())) {
      return { outcome: 'unsaved' }
    }
    this.reloading = true
    try {
      const loaded = await this.account.loadSave(saveId)
      await this.#queue?.stop()
      if (discard) {
        await this.#discardKept()
      }
      await this.#adopt(loaded)
    } catch (error) {
      return isGone(error)
        ? { outcome: 'deleted' }
        : { outcome: 'failed', refusal: refusalOf(error) }
    } finally {
      this.reloading = false
    }
    this.#markActive(saveId)
    return { outcome: 'opened' }
  }

  /**
   * Lend the save only this browser has to the upload (ADR 0010 §3): its queued
   * writes land first, and edits are refused until `run` is done. `null` when
   * they can't be stored, or there is no such save.
   */
  lend<T>(run: (local: LocalStore, saveId: string) => Promise<T>): Promise<T | null> {
    return this.#alone(async () => {
      const drained = await this.#drain()
      const saveId = this.#openId
      if (!drained || this.browser === null || saveId === undefined) {
        return null
      }
      this.reloading = true
      try {
        return await run(this.browser, saveId)
      } finally {
        this.reloading = false
      }
    })
  }

  /** Go on from the account's copy, now this browser's is gone. The upload calls it from `lend`. */
  async openUploaded(saveId: string): Promise<void> {
    this.mode = 'account'
    this.#store = this.account
    this.browser = null
    this.#markActive(saveId)
    await this.#openCreated(saveId)
  }

  /** An account save that isn't open, for its delete: `null` once it is gone. */
  async loadOther(saveId: string): Promise<LoadedSave | null> {
    try {
      return await this.account.loadSave(saveId)
    } catch (error) {
      if (isGone(error)) {
        return null
      }
      throw error
    }
  }

  /** Delete an account save that isn't open, if it is still at `revision`. */
  async deleteOther(saveId: string, revision: Revision): Promise<DeleteOutcome> {
    try {
      const { outcome } = await this.account.deleteSave(saveId, revision)
      if (outcome !== 'deleted') {
        return { outcome: 'changed' }
      }
      await this.kept.forget(saveId)
      return { outcome }
    } catch (error) {
      return { outcome: 'unconfirmed', refusal: refusalOf(error) }
    }
  }

  /**
   * Delete the open save (ADR 0031 §2), then open what boot would. Its queue is
   * stopped, not drained, since the edits go with it; a batch in flight is
   * waited for, so the delete carries the revision it made. A delete that
   * fails changes nothing, and the queue carries on. `saveId` is the save the
   * user was asked about: if another is open by now, that one is already gone.
   */
  deleteOpenSave(saveId: string): Promise<DeleteOutcome> {
    return this.#alone(() => this.#deleteOpen(saveId))
  }

  async #deleteOpen(saveId: string): Promise<DeleteOutcome> {
    const isOpen = () => this.#openId === saveId
    if (!isOpen()) {
      return { outcome: 'deleted' }
    }
    const queue = this.#requireQueue()
    const opened = this.current
    this.reloading = true
    try {
      await queue.stop()
      if (this.current !== opened) {
        // The batch in flight was refused, and the save reloaded.
        return { outcome: isOpen() ? 'changed' : 'deleted' }
      }
      const result = await this.#storeSet.deleteSave(saveId, this.#loaded.revision)
      if (result.outcome === 'conflict') {
        const unsent = queue.busy
        await this.#reopen(saveId)
        if (unsent) {
          this.notSaved = 'conflict'
          this.notSavedKept = false
        }
        return { outcome: isOpen() ? 'changed' : 'deleted' }
      }
      this.#useQueue(null)
      if (this.mode === 'account') {
        await this.kept.forget(saveId)
      }
      await this.#open({ inPlace: true })
      return { outcome: 'deleted' }
    } catch (error) {
      return { outcome: 'unconfirmed', refusal: refusalOf(error) }
    } finally {
      this.reloading = false
      if (this.#queue === queue) {
        queue.resume()
      }
    }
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
    this.#keepIfOver()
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
    const edits = editsOf(batch)
    const after = applyEdits(before, edits)
    const parsed = validateBatch(batch)
    const rejections = parsed.ok ? validateSaveAfterBatch(parsed.value, after) : parsed.rejections
    if (rejections.length > 0) {
      return { ok: false, reason: 'invalid', rejections }
    }
    this.#loaded.document = after
    this.notSaved = null
    queue.send(batch)
    this.#keepIfOver()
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
  importBatch(batch: Batch): Promise<ImportOutcome> {
    const saveId = this.#openId
    return this.#alone(() => this.#importInto(saveId, batch))
  }

  async #importInto(saveId: string | undefined, batch: Batch): Promise<ImportOutcome> {
    this.#requireQueue()
    // An earlier change goes first, or the import waits too. Landing it can
    // find the save gone, and the batch is for no other.
    if (!(await this.#drain()) || saveId === undefined || saveId !== this.#openId) {
      return { outcome: 'unavailable' }
    }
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
      const refusal = refusalOf(error)
      return { outcome: error.kind, ...(refusal && { refusal }) }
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
   * server, so account mode never asks.
   */
  async #askPersistence(): Promise<void> {
    const storage = this.#storage
    if (this.#persistenceAsked || storage == null || this.mode === 'account') {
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

  /** How many changes to the open save are not stored yet, for the warnings that they will be lost. */
  get unsent(): number {
    return this.#queue?.unsent ?? 0
  }

  /** Land every queued write before a sign-out (ADR 0010 §6). Whether they all did. */
  drain(): Promise<boolean> {
    return this.#alone(() => this.#drain())
  }

  /** Land every queued write, trying a held one once more. Whether they all did. */
  async #drain(): Promise<boolean> {
    // Read afresh each time: a refused batch reloads the save, or closes it.
    await this.settled()
    if (this.#queue?.busy) {
      this.#queue.retry()
      await this.settled()
    }
    return !this.#queue?.busy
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
    await this.#alone(async () => {
      // Another save may have opened while this one was asked about.
      if (this.#openId === saveId && !this.#queueSet.busy) {
        await this.#reopen(saveId)
      }
    })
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

  async #reload(reason: ReloadReason, replaying: boolean): Promise<void> {
    if (reason !== 'stale') {
      this.notSaved = reason
      this.notSavedKept = replaying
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

  get #openId(): string | undefined {
    return this.current?.document.save.id
  }

  #requireQueue(): WriteQueue {
    if (this.#queue === null) {
      throw new Error('no save is loaded')
    }
    return this.#queue
  }
}

/** The row changes `batch` stands for. */
const editsOf = (batch: Batch): Edit[] =>
  batch.writes.map((write) =>
    write.op === 'delete' ? { op: 'delete', entity: write.entity, id: write.id } : (write as Edit),
  )

/** A store's refusal as a result. Anything else is a bug, and is thrown. */
const refused = (error: unknown): Extract<CreateResult, { ok: false }> => {
  if (!isStorageError(error)) {
    throw error
  }
  const refusal = refusalOf(error)
  return { ok: false, reason: error.kind, ...(refusal && { refusal }) }
}

export function createActiveSave(options?: ActiveSaveOptions): ActiveSave {
  return new ActiveSave(options)
}

/** The one active save. */
export const activeSave = createActiveSave()
