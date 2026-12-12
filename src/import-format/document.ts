/**
 * The generated format document — where the design note's "documented in the
 * repo" is met (server ADR 0008, Consequences).
 *
 * Generated from the same field list, vocabularies and catalogue the schema
 * uses, so it cannot describe a format the decoders do not accept. The
 * client's AI prompt is written against it. `docs/import-format.md` is this
 * function's output, committed, and a test fails when the two differ.
 */
import {
  CONTRACT_TYPES,
  CURRENT_ABILITY_SCALES,
  HIERARCHIES,
  HOMEGROWN_STATUSES,
  OWNERSHIPS,
  WAGE_PERIODS,
} from '../vocabularies.js'
import {
  BASE_POSITIONS,
  NATIONS,
  PLAYING_TIME_CATALOGUE,
  SLOT_CODES,
  baseOf,
  positionGroupOf,
} from '../catalogue/index.js'
import {
  CANONICAL_FIELDS,
  REQUIRED_FIELDS,
  type CanonicalField,
  type CanonicalRow,
} from './schema.js'
import { toCsv, toJson } from './codec.js'

/** What each column holds, and where on FM's squad screen it comes from. */
export const FIELD_GUIDE: Readonly<
  Record<CanonicalField, { readonly fm: string; readonly value: string }>
> = {
  name: { fm: 'Player', value: 'The name as FM shows it.' },
  positions: {
    fm: 'Position',
    value: "Slot codes, at least one. FM's `D (RC), WB (R)` is `DCR`, `DCL`, `WBR`.",
  },
  current_ability_stars: {
    fm: 'Ability',
    value: 'Stars, 0–5 in half steps (`3.5`). Gold stars are never above the potential ceiling.',
  },
  current_ability_scale: {
    fm: 'Ability (star colour)',
    value: '`first_team` for gold stars, `youth` for grey.',
  },
  potential_floor: { fm: 'Potential', value: 'The lower end of the potential range, in stars.' },
  potential_ceiling: {
    fm: 'Potential',
    value: 'The upper end, in stars; never below the floor. One star figure goes in both.',
  },
  best_position: {
    fm: 'Best Pos',
    value:
      'One base position, with no side: `DC`, not `DCR`. A side slot is accepted and folded into its centre.',
  },
  best_role: { fm: 'Best Role', value: "FM's abbreviation exactly as shown (`NGK`, `CHF`)." },
  age: { fm: 'Age', value: 'Whole years, 14–50.' },
  nationality: { fm: 'Nation', value: 'A nation code from the table below — never `GB`.' },
  playing_time: {
    fm: 'Playing Time',
    value:
      "The code for FM's label, from the table below: `Star Player` is `star_player`. Goalkeeper and outfield categories differ, and need `best_position`.",
  },
  contract_expiry: { fm: 'Expires', value: '`YYYY-MM-DD`.' },
  contract_type: {
    fm: 'inferred',
    value:
      'From `Ama`, the youth badge and an absent wage. Defaults to `full_time` on a new player.',
  },
  ownership: {
    fm: 'Inf (`Loa`)',
    value: '`on_loan` for a player loaned in. Defaults to `owned`.',
  },
  homegrown_status: { fm: 'Home-Grown Status', value: 'Defaults to `none`.' },
  counts_as_foreign: {
    fm: 'the registration screen',
    value:
      '`true` if the column marking a foreign or non-EU place marks the player, `false` if it does not; empty if the screen does not show one. Never worked out from `nationality`.',
  },
  transfer_value_low: {
    fm: 'Transfer Value',
    value: 'A plain number in the amount FM shows. A single figure goes in both ends.',
  },
  transfer_value_high: { fm: 'Transfer Value', value: 'The upper end; never below the low.' },
  wage_amount: {
    fm: 'Wage',
    value: 'A plain number in the amount FM shows. Empty when there is no wage.',
  },
  wage_period: { fm: 'Wage', value: 'Required whenever a wage is given.' },
  hierarchy: { fm: 'Hierarchy', value: 'Defaults to `other`.' },
  selected_slot: {
    fm: 'the current lineup',
    value:
      'The slot code the player is picked at in the starting eleven; empty for everyone else. Need not be one of their `positions`. Places the eleven on the depth chart and is never stored on the player.',
  },
}

const VOCABULARIES: ReadonlyArray<readonly [CanonicalField, readonly string[]]> = [
  ['current_ability_scale', CURRENT_ABILITY_SCALES],
  ['contract_type', CONTRACT_TYPES],
  ['ownership', OWNERSHIPS],
  ['homegrown_status', HOMEGROWN_STATUSES],
  ['wage_period', WAGE_PERIODS],
  ['hierarchy', HIERARCHIES],
]

/** The worked example both forms show — and a test decodes. */
export const EXAMPLE_ROWS: readonly CanonicalRow[] = [
  {
    name: 'Martin Ødegaard',
    positions: ['AMC', 'MC'],
    current_ability_stars: 4.5,
    current_ability_scale: 'first_team',
    potential_floor: 4.5,
    potential_ceiling: 5,
    best_position: 'AMC',
    best_role: 'AP',
    age: 27,
    nationality: 'NO',
    playing_time: 'star_player',
    contract_expiry: '2028-06-30',
    transfer_value_low: 90000000,
    transfer_value_high: 110000000,
    wage_amount: 240000,
    wage_period: 'per_week',
    counts_as_foreign: true,
    hierarchy: 'team_leader',
    selected_slot: 'AMC',
  },
  {
    name: 'Ethan Nwaneri',
    positions: ['AMR', 'AMC'],
    current_ability_stars: 2,
    current_ability_scale: 'youth',
    potential_floor: 3.5,
    potential_ceiling: 4.5,
    age: 18,
    nationality: 'GB-ENG',
    contract_type: 'youth',
    homegrown_status: 'trained_at_club',
    counts_as_foreign: false,
  },
  {
    name: 'Jack Porter',
    positions: ['GK'],
    current_ability_stars: 1,
    current_ability_scale: 'youth',
    potential_floor: 2.5,
    potential_ceiling: 3.5,
  },
]

const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n')

/** The format document, as Markdown. */
export function renderFormatDocument(): string {
  const required = new Set<string>(REQUIRED_FIELDS)
  return `# The canonical import format

This file is generated from \`@thoross/fm-squad-planner-shared\`'s
\`./import-format\`. Do not edit it by hand.

A squad import is **one file of players**, in CSV or JSON. Both forms hold the
same rows: one row is one player, and its fields are the player's own, plus
\`selected_slot\`, which places the starting eleven and is never stored.

## Rules

- **Values are normalised, not FM's display text**: slot codes rather than
  \`D (RC)\`, plain numbers rather than \`£1.2M\`, dates as \`YYYY-MM-DD\`, and
  the vocabulary values below rather than FM's badges.
- **Money is the amount FM shows**, as a plain number. Nothing is converted.
  A value FM does not show (\`Not for Sale\`, \`-\`) is left empty.
- **Leave a field empty when FM does not show it.** Empty means "not supplied":
  a new player gets the default, an existing player keeps what is stored.
- **Unknown fields are an error.** Use exactly the field names below.
- The badges \`Lst\`, \`Wnt\`, \`Rst\`, \`Ctr\` and \`U19\` have no field and are left out.
- There is no \`id\`, no club and no season: an import targets the active club.
- **Ability imported from screenshots cannot be trusted.** Every import is
  reviewed before anything is saved.

## Fields

${table(
  ['Field', 'Required', 'FM column', 'Value'],
  CANONICAL_FIELDS.map((field) => [
    `\`${field}\``,
    required.has(field) ? 'yes' : 'no',
    FIELD_GUIDE[field].fm,
    FIELD_GUIDE[field].value,
  ]),
)}

## Vocabularies

${VOCABULARIES.map(([field, values]) => `- \`${field}\`: ${values.map((v) => `\`${v}\``).join(', ')}`).join('\n')}

## CSV

- RFC 4180, UTF-8, with a **header row of field names** in any order.
- An empty cell is "not supplied"; an optional column may be left out entirely.
- \`positions\` is the only list, written in one cell separated by \`;\`: \`DCR;DCL;WBR\`.
- Numbers are plain: \`1200000\`, \`3.5\` — no separators, symbols or units.
- Booleans are \`true\` or \`false\`; a spreadsheet's \`TRUE\` and \`FALSE\` are accepted.

\`\`\`csv
${toCsv(EXAMPLE_ROWS).replaceAll('\r\n', '\n').trimEnd()}
\`\`\`

## JSON

A bare array of player objects. \`positions\` is an array; an absent key or
\`null\` is "not supplied".

\`\`\`json
${toJson(EXAMPLE_ROWS).trimEnd()}
\`\`\`

## Slot codes

A \`best_position\` is a **base position** — the slot code with its side folded
away. There are 14: ${BASE_POSITIONS.map((code) => `\`${code}\``).join(', ')}.

${table(
  ['Slot code', 'Position group', 'Base position'],
  SLOT_CODES.map((code) => [`\`${code}\``, positionGroupOf(code)!, `\`${baseOf(code) ?? ''}\``]),
)}

## Playing-time categories

FM's label, as shown, and the code that goes in \`playing_time\`. FM offers a
goalkeeper and an outfield player different lists: a goalkeeper (best position
\`GK\`) may hold the \`goalkeeper\` and \`any\` categories, everyone else the
\`outfield\` and \`any\` ones. A row whose category does not fit its
\`best_position\` is refused. The prospect categories fit any age.

${table(
  ['FM label', 'Code', 'Fits'],
  PLAYING_TIME_CATALOGUE.map((entry) => [entry.label, `\`${entry.code}\``, entry.fit]),
)}

## Nation codes

ISO 3166-1 alpha-2, plus Kosovo as \`XK\` and FM's four home nations as
\`GB-ENG\`, \`GB-SCT\`, \`GB-WLS\` and \`GB-NIR\`. There is **no \`GB\`**. FM's
own three-letter codes (\`ENG\`, \`BRA\`) are not accepted.

${table(
  ['Code', 'Nation', 'Also known as'],
  NATIONS.map((nation) => [`\`${nation.code}\``, nation.name, nation.aliases.join(', ')]),
)}
`
}
