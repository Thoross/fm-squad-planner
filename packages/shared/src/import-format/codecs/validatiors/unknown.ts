import type { CSVHeader, ImportFileError } from '../index.js'

export const hasUnknownColumns =
  (header: CSVHeader, unknown: string[]) => (errors: ImportFileError[]) => {
    if (unknown.length > 0) {
      errors.push({
        message: `Unknown column${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}.`,
        line: header.line,
      })
    }
    return errors
  }
