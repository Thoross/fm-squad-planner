// Paste (ADR 0022 §4): an AI's answer arrives as text in a chat, so `/import`
// takes it pasted and turns it into a file for the same pipeline. It is always
// `pasted.json`, so the JSON adapter reads it; nothing sniffs the content.

// One fence wrapping the whole text, with an optional info string (`json`).
const FENCE = /^\s*```[^\n`]*\r?\n([\s\S]*?)\r?\n```\s*$/

/**
 * `text` without one code fence wrapping all of it, since selecting an answer
 * by hand often takes the fence. That is the only cleanup: anything else wrong
 * is left for the decoder to report.
 */
function stripFence(text: string): string {
  return FENCE.exec(text)?.[1] ?? text
}

/** The name every pasted file has, so the review can say it was pasted. */
export const PASTED_NAME = 'pasted.json'

/** Pasted text as the file the JSON adapter reads. */
export function pastedFile(text: string): File {
  return new File([stripFence(text)], PASTED_NAME, { type: 'application/json' })
}
