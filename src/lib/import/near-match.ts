// The possible-match hint (ADR 0014 §5): a proposed add whose name is close to
// a squad player's gets that player as a suggestion, never applied. Names are
// compared as `normaliseName` keys with punctuation also stripped, and a pair
// hints when any of three rules holds. A hint is only a suggestion, so a rule
// that sometimes hints at a different player (`Silva` / `Silvan`) is accepted.
import { normaliseName } from '@thoross/fm-squad-planner-shared/import-format'

/**
 * Keys up to this many characters allow `MAX_DISTANCE_SHORT` edits, longer
 * ones `MAX_DISTANCE_LONG`. The length is the shorter key's, the stricter
 * reading of ADR 0014 §5.
 */
export const SHORT_KEY = 5
export const MAX_DISTANCE_SHORT = 1
export const MAX_DISTANCE_LONG = 2
/** A token matches a longer one it starts, from this many letters. */
export const MIN_PREFIX = 2
/**
 * A token this short or shorter may also abbreviate a longer one: its letters
 * in order, starting and ending with the longer one's (`jr` for `junior`).
 * ADR 0014 §5's own `Vinícius Jr.` example needs this beside the prefix rule.
 */
export const MAX_ABBREVIATION = 3

export interface Candidate {
  readonly id: string
  readonly name: string
}

/** The match key with punctuation gone: `N'Golo Kanté` → `ngolo kante`. */
function keyOf(name: string): string {
  return normaliseName(name)
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/ +/g, ' ')
    .trim()
}

/** Optimal-string-alignment Damerau–Levenshtein: a swap of neighbours is one edit. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2]![j - 2]! + 1)
      }
      d[i]![j] = best
    }
  }
  return d[a.length]![b.length]!
}

/** `short` stands for `long`: equal, a prefix, or a short abbreviation. */
function tokenWithin(short: string, long: string): boolean {
  if (short === long) {
    return true
  }
  if (short.length >= MIN_PREFIX && long.startsWith(short)) {
    return true
  }
  // An abbreviation keeps both ends of the word (`jr`, `snr`), so a short
  // first name inside a longer one (`ben` in `bernardo`) is not one.
  if (
    short.length < MIN_PREFIX ||
    short.length > MAX_ABBREVIATION ||
    short[0] !== long[0] ||
    short.at(-1) !== long.at(-1)
  ) {
    return false
  }
  let at = 0
  for (const letter of long) {
    if (letter === short[at]) {
      at++
    }
  }
  return at === short.length
}

/** Rule 2: every token of one name appears in the other, whole or as a prefix. */
function contained(a: readonly string[], b: readonly string[]): boolean {
  const within = (few: readonly string[], many: readonly string[]) =>
    few.every((token) => many.some((other) => tokenWithin(token, other)))
  if (a.length === b.length) {
    return within(a, b) || within(b, a)
  }
  return a.length < b.length ? within(a, b) : within(b, a)
}

/** Rule 3: the same surname, and one first name is the other's initial. */
function initialAndSurname(a: readonly string[], b: readonly string[]): boolean {
  if (a.length < 2 || b.length < 2 || a.at(-1) !== b.at(-1)) {
    return false
  }
  const [first, other] = [a[0]!, b[0]!]
  return (first.length === 1 || other.length === 1) && first[0] === other[0]
}

/**
 * The one candidate `name` is close to, or `null`. The lowest edit distance
 * wins, and a tie goes by name order.
 */
export function nearMatch(name: string, candidates: readonly Candidate[]): string | null {
  const key = keyOf(name)
  const tokens = key.split(' ')
  let best: { readonly candidate: Candidate; readonly distance: number } | null = null
  for (const candidate of candidates) {
    const other = keyOf(candidate.name)
    const otherTokens = other.split(' ')
    const edits = distance(key, other)
    const allowed =
      Math.min(key.length, other.length) <= SHORT_KEY ? MAX_DISTANCE_SHORT : MAX_DISTANCE_LONG
    const close =
      edits <= allowed || contained(tokens, otherTokens) || initialAndSurname(tokens, otherTokens)
    if (
      close &&
      (best === null ||
        edits < best.distance ||
        (edits === best.distance && candidate.name.localeCompare(best.candidate.name) < 0))
    ) {
      best = { candidate, distance: edits }
    }
  }
  return best?.candidate.id ?? null
}
