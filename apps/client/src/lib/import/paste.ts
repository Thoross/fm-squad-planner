// Paste (ADR 0022 §4): an AI's answer arrives as text in a chat, so `/import`
// takes it pasted and turns it into a file for the same pipeline. It is always
// `pasted.json`, so the JSON adapter reads it; nothing sniffs the content.
import type { ImportFileError } from '@thoross/fm-squad-planner-shared/import-format'

// An opening code fence, with an optional info string (`json`), and its close
// if the text has one at the very end. A cut-off answer loses the close.
const OPENING_FENCE = /^\s*```[^\n`]*\r?\n/
const CLOSING_FENCE = /\r?\n```\s*$/

/**
 * `text` without the one code fence wrapping it, since selecting an answer by
 * hand often takes the fence, and where what is left starts in `text`. That is
 * the only cleanup: anything else wrong is left for the decoder to report.
 */
function unfenced(text: string): { readonly body: string; readonly start: number } {
  const opening = OPENING_FENCE.exec(text)
  if (opening === null) {
    return { body: text, start: 0 }
  }
  const start = opening[0].length
  const rest = text.slice(start)
  // An empty answer has its close straight after the opening.
  const close = /^```\s*$/.test(rest) ? { index: 0 } : CLOSING_FENCE.exec(rest)
  return { body: close === null ? rest : rest.slice(0, close.index), start }
}

/** The name every pasted file has, so the review can say it was pasted. */
export const PASTED_NAME = 'pasted.json'

/** Pasted text as the file the JSON adapter reads. */
export function pastedFile(text: string): File {
  return new File([unfenced(text).body], PASTED_NAME, { type: 'application/json' })
}

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y

/**
 * Where `s` stops being one JSON value: the index of the first character a
 * parser can't take, or `s.length` if it ends early, and whether a whole value
 * came before it. `null` when it is JSON. Scanned here because each browser's
 * parser words its errors differently, and V8's often give no position.
 */
function firstFault(s: string): { readonly at: number; readonly afterValue: boolean } | null {
  let i = 0
  const skipSpace = () => {
    while (' \t\n\r'.includes(s[i] ?? 'x')) {
      i++
    }
  }
  const expect = (c: string) => {
    skipSpace()
    if (s[i] !== c) {
      throw i
    }
    i++
  }
  const string = () => {
    expect('"')
    for (; i < s.length; i++) {
      if (s[i] === '\\') {
        i++
      } else if (s[i] === '"') {
        i++
        return
      } else if (s[i]! < ' ') {
        throw i
      }
    }
    throw i
  }
  const list = (close: string, item: () => void) => {
    skipSpace()
    if (s[i] === close) {
      i++
      return
    }
    for (;;) {
      item()
      skipSpace()
      if (s[i] === close) {
        i++
        return
      }
      expect(',')
    }
  }
  const value = (): void => {
    skipSpace()
    const c = s[i]
    if (c === '{') {
      i++
      list('}', () => {
        string()
        expect(':')
        value()
      })
    } else if (c === '[') {
      i++
      list(']', value)
    } else if (c === '"') {
      string()
    } else {
      const word = ['true', 'false', 'null'].find((w) => s.startsWith(w, i))
      NUMBER.lastIndex = i
      const length = word?.length ?? (NUMBER.test(s) ? NUMBER.lastIndex - i : 0)
      if (length === 0) {
        // A word cut off at the end, like `tr`, ends early rather than wrong.
        const tail = s.slice(i)
        throw tail !== '' && ['true', 'false', 'null'].some((w) => w.startsWith(tail))
          ? s.length
          : i
      }
      i += length
    }
  }
  try {
    value()
  } catch (at) {
    return { at: at as number, afterValue: false }
  }
  skipSpace()
  return i < s.length ? { at: i, afterValue: true } : null
}

/**
 * Why pasted text isn't JSON, as the line, counted in the text as pasted, and
 * what to do (Figma 41-2); `null` when it parses.
 */
export function pasteRefusal(text: string): ImportFileError | null {
  const { body, start } = unfenced(text)
  const fault = firstFault(body)
  if (fault === null) {
    return null
  }
  const lineOf = (index: number) => text.slice(0, start + index).split('\n').length
  if (body.slice(fault.at).trim() === '') {
    return {
      line: lineOf(body.trimEnd().length),
      message:
        'the JSON ends early, so the AI’s answer was probably cut off. Ask it to finish, then paste the whole answer.',
    }
  }
  if (fault.afterValue || fault.at === body.search(/\S/)) {
    return {
      line: lineOf(fault.at),
      message:
        'the AI’s words are mixed in with the JSON. Paste only the JSON, from its first [ to its last ].',
    }
  }
  return {
    line: lineOf(fault.at),
    message: 'this isn’t valid JSON. Ask the AI to check its answer, then paste it again.',
  }
}
