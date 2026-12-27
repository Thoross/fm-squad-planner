/**
 * A name that already ends in a number, such as "Sam Okafor (2)". A longer one is
 * part of the name, since adding 1 to a big enough number changes nothing.
 */
const NUMBERED = /^(.*) \((\d{1,9})\)$/

const same = (name: string) => name.trim().toLowerCase()

/**
 * The name an import or an upload takes in the account (ADR 0031 §3): its own,
 * or with the next free number when that is in use. A number it already has is
 * counted on, never nested.
 */
export const freeName = (name: string, taken: readonly string[]): string => {
  const used = new Set(taken.map(same))
  const [, base = name.trim(), number = '1'] = NUMBERED.exec(name.trim()) ?? []
  let free = name
  for (let n = Number(number) + 1; used.has(same(free)); n++) {
    free = `${base} (${n})`
  }
  return free
}
