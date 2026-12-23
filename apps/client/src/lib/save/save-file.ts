// JSON save export and import (ADR 0017): one envelope on the local
// `schema_version`, the save document only, with what the store sets stripped
// on the way out and every id minted fresh on the way in. Plain functions: the
// settings screen drives them, and both modes serialise the save they hold.
import {
  formatRejection,
  validateSave,
  type Rejection,
  type Save,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { isRow as isObject, mintFreshIds } from './fresh-ids'
import { MIGRATIONS, runSteps, type MigrationChain } from '#lib/storage/local/migrations.ts'

/** The envelope's `format`: anything else is not a save file. */
export const SAVE_FILE_FORMAT = 'fmsp-save'

/** A file to hand the browser. */
export interface SaveFile {
  readonly name: string
  readonly contents: string
}

/** Set by the store, never by a user: a file without them imports as a create (ADR 0002). */
const SET_BY_THE_STORE = new Set(['version', 'created_at', 'updated_at'])

/**
 * The save as a file (ADR 0017 §1, §2): every id and pointer kept, every row's
 * `version` and timestamps stripped. The snapshot is not the save's, so it is
 * never in the file.
 */
export function exportSave(bundle: SaveBundle, now: Date): SaveFile {
  const contents = JSON.stringify(
    {
      format: SAVE_FILE_FORMAT,
      schema_version: MIGRATIONS.current,
      exported_at: now.toISOString(),
      save: bundle,
    },
    (key, value: unknown) => (SET_BY_THE_STORE.has(key) ? undefined : value),
    2,
  )
  return { name: saveFileName(bundle.save, now), contents }
}

/** Characters a file name can't hold on one OS or another, and control characters. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[<>:"/\\|?*\u0000-\u001f]/g

/** `<save name> — <game_label> — <YYYY-MM-DD>.fmsp.json`, on the local date (ADR 0017 §5, ADR 0031 §3). */
export function saveFileName(save: Save, on: Date): string {
  const day = [on.getFullYear(), on.getMonth() + 1, on.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
  return `${save.name} — ${save.game_label} — ${day}`.replace(UNSAFE, '') + '.fmsp.json'
}

export type ReadSaveFile =
  | { readonly ok: true; readonly bundle: SaveBundle }
  | { readonly ok: false; readonly reason: 'not_a_save' | 'newer' }
  | { readonly ok: false; readonly reason: 'invalid'; readonly rejections: readonly Rejection[] }

export interface ReadOptions {
  readonly chain?: MigrationChain
  readonly mint?: () => string
}

/**
 * A file's text as a save to create (ADR 0017 §4): parse, check the format and
 * `schema_version`, migrate an older file through the local chain, mint every
 * id fresh, then validate with Groups A and B. Any rejection refuses the whole
 * file. Nothing is written here.
 */
export function readSaveFile(text: string, options: ReadOptions = {}): ReadSaveFile {
  const { chain = MIGRATIONS, mint = () => crypto.randomUUID() } = options
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not_a_save' }
  }
  if (
    !isObject(file) ||
    file.format !== SAVE_FILE_FORMAT ||
    !isSchemaVersion(file.schema_version)
  ) {
    return { ok: false, reason: 'not_a_save' }
  }
  if (file.schema_version > chain.current) {
    return { ok: false, reason: 'newer' }
  }
  if (!isObject(file.save)) {
    return { ok: false, reason: 'not_a_save' }
  }

  // The chain's steps take the stored document's shape (ADR 0003 §2).
  const migrated = runSteps(
    { schema_version: file.schema_version, revision: 0, document: file.save, applied_batches: [] },
    file.schema_version,
    chain,
  ) as { document: object }

  const checked = validateSave(mintFreshIds(migrated.document, mint))
  return checked.ok
    ? { ok: true, bundle: checked.value }
    : { ok: false, reason: 'invalid', rejections: checked.rejections }
}

/** What the import screen says about a refused file, one line each. */
export function refusalMessages(read: Extract<ReadSaveFile, { ok: false }>): readonly string[] {
  switch (read.reason) {
    case 'not_a_save':
      return ['This file isn’t an FM Squad Planner save.']
    case 'newer':
      return [
        'This file was made by a newer version of FM Squad Planner. Reload the page to update, then import it again.',
      ]
    case 'invalid':
      return read.rejections.map(formatRejection)
  }
}

const isSchemaVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1
