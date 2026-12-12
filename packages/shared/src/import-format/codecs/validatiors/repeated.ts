import type { CSVHeader, ImportFileError } from '../index.js'

export const hasRepeatedColumns =
  (header: CSVHeader, columns: string[]) => (errors: ImportFileError[]) => {
    const repeated = columns.filter((name, i) => columns.indexOf(name) !== i)
    if (repeated.length > 0) {
      errors.push({
        message: `Column listed twice: ${[...new Set(repeated)].join(', ')}.`,
        line: header.line,
      })
    }
    return errors
  }
