// PROTOTYPE, throwaway (sc-54). Every state `/account` can be in, one Figma frame each.
export const EMAIL = 'sam.okafor@example.com'
export const LONG_EMAIL = 'bartholomew.featherstonehaugh-montgomery+footballmanager@mail.example.co.uk'

export const STATES = {
  card: 'Page',
  'long-email': 'Page: long email',
  'password-changed': 'Page: password changed',
  password: 'Password: ask',
  'password-opening': 'Password: opening',
  'password-failed': 'Password: couldn’t start',
  'password-limited': 'Password: too many',
  delete: 'Delete: ask',
  'delete-loading': 'Delete: loading saves',
  'delete-waking': 'Delete: waking the server',
  'delete-load-failed': 'Delete: couldn’t load saves',
  'delete-no-saves': 'Delete: no saves',
  'delete-browser-save': 'Delete: browser-only save too',
  'delete-saving': 'Delete: sending changes',
  'delete-undrained': 'Delete: changes not sent',
  'delete-downloading': 'Delete: downloading',
  'delete-download-failed': 'Delete: download failed',
  'delete-downloaded': 'Delete: check downloads',
  'delete-deleting': 'Delete: deleting',
  'delete-unconfirmed': 'Delete: couldn’t confirm',
  deleted: 'Gone: nothing exported',
  'deleted-files': 'Gone: files exported',
  'deleted-kept': 'Gone: browser save kept',
  'deleted-both': 'Gone: browser save deleted',
  'deleted-failed': 'Gone: browser save not deleted',
} as const

export type State = keyof typeof STATES
export type Go = (state: State) => void

export const VARIANTS = { A: 'One card, rows', B: 'Settings sections', C: 'Identity panel' } as const
export type Variant = keyof typeof VARIANTS

export const SAVES = [
  { name: 'Road to Europe', file: 'Road to Europe — FM26 — 2026-12-29.fmsp.json' },
  { name: 'Sam Okafor', file: 'Sam Okafor — FM26 — 2026-12-29.fmsp.json' },
  { name: 'Journeyman', file: 'Journeyman — FM26 — 2026-12-29.fmsp.json' },
]
export const BROWSER_SAVE = {
  name: 'Lower league',
  file: 'Lower league — FM26 — 2026-12-29.fmsp.json',
  where: 'Club A, 2025/26',
}
