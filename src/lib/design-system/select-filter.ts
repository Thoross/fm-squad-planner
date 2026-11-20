// What the one select (ADR 0005 §3) is given, and how typing narrows it.
// Plain functions, so the matching rules are tested without a browser.

/** One row of the one select. Variants differ only in what they pass. */
export interface SelectOption {
  /** What the select binds. A role's key is `<position group>::<name>`. */
  readonly key: string
  readonly label: string
  /** Shown dimmed beside the label, and searched. */
  readonly detail?: string
  /** Extra terms that are searched but never shown. */
  readonly search?: string
  /** Shown greyed and never picked, such as a code another row has taken. */
  readonly disabled?: boolean
}

// Letters that Unicode does not decompose into a base and a mark.
const BY_HAND: Record<string, string> = { ø: 'o', æ: 'ae', ß: 'ss', ł: 'l', đ: 'd' }

/** Lower case with diacritics removed, so `ode` finds Ødegaard. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[øæßłđ]/g, (letter) => BY_HAND[letter])
}

/**
 * The options every typed token is found in, across label, detail and search.
 * Label-prefix matches come first; catalogue order is kept otherwise.
 */
export function filterOptions(options: readonly SelectOption[], text: string): SelectOption[] {
  const tokens = fold(text)
    .split(/\s+/)
    .filter((token) => token !== '')
  const query = tokens.join(' ')
  if (tokens.length === 0) {
    return [...options]
  }
  const matches = options.filter((option) => {
    const haystack = fold([option.label, option.detail, option.search].join(' '))
    return tokens.every((token) => haystack.includes(token))
  })
  const prefixed = (option: SelectOption) => fold(option.label).startsWith(query)
  return [...matches.filter(prefixed), ...matches.filter((option) => !prefixed(option))]
}
