// Hand a file to the browser as a download: a JSON save export (ADR 0017).
import type { SaveFile } from './save-file'

/** Long enough for any browser to have started reading the file. */
const RELEASE_AFTER_MS = 10_000

export function downloadFile(file: SaveFile): void {
  const url = URL.createObjectURL(new Blob([file.contents], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), RELEASE_AFTER_MS)
}
