// Moments in words: when a save was last edited (ADR 0031 §4), and when a rate
// limit lets go (server ADR 0023 §7).
const relative = new Intl.RelativeTimeFormat('en-GB')

/** Largest first, each in seconds. Months and years are average lengths. */
const UNITS = [
  ['year', 31_557_600],
  ['month', 2_629_800],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
] as const

/** "Edited 3 days ago", in whole units, rounded down. */
export const editedAgo = (editedAt: string, now: number = Date.now()): string => {
  const seconds = (now - Date.parse(editedAt)) / 1000
  const unit = UNITS.find(([, length]) => seconds >= length)
  return unit === undefined
    ? 'Edited just now'
    : `Edited ${relative.format(-Math.floor(seconds / unit[1]), unit[0])}`
}

/** "in 5 minutes", rounded up so it is never too early, or "later". */
export const retryWhen = (seconds: number | undefined): string => {
  if (seconds === undefined) {
    return 'later'
  }
  return seconds > 3_600
    ? relative.format(Math.ceil(seconds / 3_600), 'hour')
    : relative.format(Math.ceil(seconds / 60), 'minute')
}
