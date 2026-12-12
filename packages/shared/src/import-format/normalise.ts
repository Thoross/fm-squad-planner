/**
 * The matching key (server ADR 0008 §6): a name **case-folded,
 * accent-folded and whitespace-collapsed**, so `José  Gómez` = `jose gomez`.
 *
 * Exact equality on this key is the only automatic match. Fuzzy near-misses
 * are a *hint* the client computes, never a match (§6.6).
 */

/**
 * Letters Unicode does not decompose into a base letter and a mark, so NFD
 * alone would leave them — common in FM squads (Ødegaard, Błaszczykowski,
 * Þórðarson).
 */
const UNDECOMPOSED: Readonly<Record<string, string>> = {
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  ı: 'i',
  ħ: 'h',
}
const UNDECOMPOSED_LETTERS = new RegExp(`[${Object.keys(UNDECOMPOSED).join('')}]`, 'gu')

/** The key two names must share to be proposed as the same player. */
export function normaliseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(UNDECOMPOSED_LETTERS, (ch) => UNDECOMPOSED[ch]!)
    .replace(/\s+/gu, ' ')
    .trim()
}
