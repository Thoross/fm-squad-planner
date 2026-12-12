/** Why a file could not be read as rows. `line` is 1-based, where there is one. */
export interface ImportFileError {
  readonly message: string
  readonly line: number | null
}

export type DecodeResult =
  | { readonly ok: true; readonly rows: readonly unknown[] }
  | { readonly ok: false; readonly errors: readonly ImportFileError[] }

export interface CSVHeader {
  line: number
  cells: string[]
}

export * from './csv.js'
export * from './json.js'
