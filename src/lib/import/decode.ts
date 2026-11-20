// From a picked file to the review's rows (ADR 0014 §1). An adapter takes a
// `File`, since a later XLSX adapter reads bytes, and only converts: it returns
// rows as the file holds them, or file-level errors, and never validates. `validateCanonicalRows`
// runs once, after whichever adapter ran, so a new format is a new adapter and
// never a second path. The file's extension picks the adapter; nothing sniffs
// the content.
import type { Rejection } from '@thoross/fm-squad-planner-shared'
import {
  fromCsv,
  fromJson,
  validateCanonicalRows,
  type CanonicalRow,
  type DecodeResult,
  type ImportFileError,
} from '@thoross/fm-squad-planner-shared/import-format'

export interface ImportAdapter {
  readonly id: 'canonical-csv' | 'canonical-json'
  /** Lower case, with the dot: `.csv`. */
  readonly extensions: readonly string[]
  decode(file: File): Promise<DecodeResult>
}

export const ADAPTERS: readonly ImportAdapter[] = [
  { id: 'canonical-csv', extensions: ['.csv'], decode: async (file) => fromCsv(await file.text()) },
  {
    id: 'canonical-json',
    extensions: ['.json'],
    decode: async (file) => fromJson(await file.text()),
  },
]

/**
 * One row of the file, in its place: what the file says, and the row as
 * validated, or `null` with why not.
 */
export interface FileRow {
  readonly index: number
  readonly raw: unknown
  readonly row: CanonicalRow | null
  readonly rejections: readonly Rejection[]
}

/** The parsed file the review holds, fixed once the file is read. */
export interface ParsedFile {
  readonly name: string
  readonly rows: readonly FileRow[]
}

export type DecodedFile =
  | { readonly ok: true; readonly file: ParsedFile }
  | { readonly ok: false; readonly errors: readonly ImportFileError[] }

/** Decode `file` with the adapter its extension names, then validate every row. */
export async function decodeFile(
  file: File,
  adapters: readonly ImportAdapter[] = ADAPTERS,
): Promise<DecodedFile> {
  const name = file.name.toLowerCase()
  const adapter = adapters.find((a) => a.extensions.some((ext) => name.endsWith(ext)))
  if (adapter === undefined) {
    const accepted = adapters.flatMap((a) => a.extensions).join(' or ')
    return {
      ok: false,
      errors: [
        {
          message: `${file.name} isn’t a file this can read. Pick a ${accepted} file.`,
          line: null,
        },
      ],
    }
  }
  const decoded = await adapter.decode(file)
  if (!decoded.ok) {
    return decoded
  }
  const { accepted, rejected } = validateCanonicalRows(decoded.rows)
  const rows = decoded.rows.map((raw, index): FileRow => {
    const kept = accepted.find((a) => a.index === index)
    return {
      index,
      raw,
      row: kept?.row ?? null,
      rejections: rejected.find((r) => r.index === index)?.rejections ?? [],
    }
  })
  return { ok: true, file: { name: file.name, rows } }
}
