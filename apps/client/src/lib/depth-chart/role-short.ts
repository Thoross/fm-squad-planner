// A role's short form, as FM26's squad export writes it (`NCB`, `IWB`, `CHF`):
// the first letter of each word, a hyphenated word one letter a part. No
// official list was found online, and the catalogue holds full names only
// (shared package, server ADR 0002), so the form is derived from the export's
// pattern. Playmaking and Pressing Wing-Back both come out `PWB`.
// shortcut: derived from the export's pattern; move a checked list into the
// shared catalogue once every role has been seen in an export.

/** Words FM shortens other than by their first letter. */
const WORDS: Record<string, string> = {
  Goalkeeper: 'GK',
  Channel: 'CH',
  'No-Nonsense': 'N',
}

export const roleShort = (name: string): string =>
  name
    .split(' ')
    .map(
      (word) =>
        WORDS[word] ??
        word
          .split('-')
          .filter((part) => part !== 'to')
          .map((part) => part[0])
          .join(''),
    )
    .join('')
