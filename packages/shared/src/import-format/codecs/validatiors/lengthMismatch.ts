import type { CSVHeader, ImportFileError } from '../index.js'

export const hasColumnsLengthMismatch =
  (body: CSVHeader[], columns: string[]) => (errors: ImportFileError[]) => {
    for (const record of body) {
      if (record.cells.length !== columns.length) {
        errors.push({
          message: `Has ${record.cells.length} cells, but the header has ${columns.length}.`,
          line: record.line,
        })
      }
    }
    return errors
  }
