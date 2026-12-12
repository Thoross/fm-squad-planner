// The AI import prompt (ADR 0022): what the author hands an AI alongside FM
// screenshots to get a file `/import` reads. A preamble covering what only
// screenshots raise (§5), then the pinned package's format document verbatim
// (§1), so the prompt can never describe a format the decoder doesn't. It is
// one fixed string: no game version, club or roster goes into it (§2).
//
// Whenever the preamble changes, one manual trial on real screenshots of a
// squad and its lineup must import before it ships (§6).
import { renderFormatDocument } from '@thoross/fm-squad-planner-shared/import-format'

export const PROMPT_PREAMBLE = `# Football Manager screenshots to a squad file

The images I attach are Football Manager screenshots of one club’s squad. Read them and return the squad as one JSON array in the format described below, in a single fenced code block, with no other text before or after it.

- **One player, one object.** The same player often appears in several screenshots: a scrolled list, the squad view and the lineup. Merge everything you see about them into one object; never repeat a player.
- **Only what is visible.** Fill a field only from what a screenshot shows. Never fill one from what you know about the real player.
- **What you can’t read, leave it out.** Omit a field you can’t see or read clearly. The required fields are the exception: always give \`name\`, \`positions\`, \`current_ability_stars\`, \`current_ability_scale\`, \`potential_floor\` and \`potential_ceiling\` your best reading, even when unsure. Never leave a player out because a value is hard to read.
- **No notes.** Unknown keys are errors, so add no comment or note fields, and put nothing outside the code block, not even a caveat.
- **Which screens help.** The squad view, with as many of the format’s columns as are shown; the starting lineup, for \`selected_slot\`; and, optionally, the registration screen, for \`counts_as_foreign\`. Work with any subset of these you are given.

The format follows. Where it describes CSV as well, ignore that: return JSON only.`

/** The prompt `/import` copies: the preamble, then the format document. */
export const IMPORT_PROMPT = `${PROMPT_PREAMBLE}\n\n${renderFormatDocument()}`
