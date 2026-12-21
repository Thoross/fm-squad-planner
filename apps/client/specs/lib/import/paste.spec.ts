// Paste (ADR 0022 §4): pasted text becomes `pasted.json` for the JSON adapter,
// with one wrapping code fence stripped first and nothing else cleaned up.
import { describe, expect, it } from 'vite-plus/test'
import { pastedFile, pasteRefusal } from '#lib/import/paste.ts'

/** What the JSON adapter would read from `text` pasted. */
async function read(text: string): Promise<string> {
  return pastedFile(text).text()
}

describe('pastedFile', () => {
  it('is always pasted.json, so the JSON adapter reads it', () => {
    expect(pastedFile('name,positions').name).toBe('pasted.json')
  })

  it('leaves unfenced text alone', async () => {
    expect(await read('[{"name":"A"}]')).toBe('[{"name":"A"}]')
  })

  it('strips a ```json fence', async () => {
    expect(await read('```json\n[1]\n```')).toBe('[1]')
  })

  it('strips a bare ``` fence', async () => {
    expect(await read('```\n[1]\n```')).toBe('[1]')
  })

  it('strips a fence with whitespace around it and CRLF line endings', async () => {
    expect(await read('  \r\n```JSON \r\n[\r\n1\r\n]\r\n```  \n')).toBe('[\r\n1\r\n]')
  })

  it('strips only one fence', async () => {
    expect(await read('```json\n```json\n[1]\n```\n```')).toBe('```json\n[1]\n```')
  })

  it('leaves a fence that does not wrap the whole text', async () => {
    const text = 'Here you go:\n```json\n[1]\n```'
    expect(await read(text)).toBe(text)
  })

  it('strips an opening fence left without its close', async () => {
    expect(await read('```json\n[1]')).toBe('[1]')
  })
})

describe('pasteRefusal (FA 14, Figma 41-2)', () => {
  const cutOff =
    'the JSON ends early, so the AI’s answer was probably cut off. Ask it to finish, then paste the whole answer.'
  const mixedIn =
    'the AI’s words are mixed in with the JSON. Paste only the JSON, from its first [ to its last ].'
  const invalid = 'this isn’t valid JSON. Ask the AI to check its answer, then paste it again.'

  it('is null for text that parses, fenced or not, closed or not', () => {
    expect(pasteRefusal('```json\n[1]\n```')).toBeNull()
    expect(pasteRefusal('```json\n[{"name": "A"}]')).toBeNull()
    expect(pasteRefusal('[{}, []]')).toBeNull()
  })

  it('says a cut-off answer ends early, on its last line, counting the fence', () => {
    expect(pasteRefusal('```json\n[\n  {\n    "name": "Luke Martin",\n    "current_abil')).toEqual({
      line: 5,
      message: cutOff,
    })
  })

  it('says a cut-off answer ends early when it stops between values or mid-word', () => {
    expect(pasteRefusal('[\n  {"name": "A"},\n')).toEqual({ line: 2, message: cutOff })
    expect(pasteRefusal('[\n  {"injured": tr')).toEqual({ line: 2, message: cutOff })
    expect(pasteRefusal('```json\n```')).toEqual({ line: 2, message: cutOff })
  })

  it('names the line where the AI’s words start, before or after the JSON', () => {
    expect(pasteRefusal('\nSure! Here is the squad.\n[1]')).toEqual({ line: 2, message: mixedIn })
    expect(pasteRefusal('[\n1\n]\nHope that helps!')).toEqual({ line: 4, message: mixedIn })
  })

  it('names the line of any other mistake, CRLF or not, whatever the browser', () => {
    expect(pasteRefusal('[\r\n1,\r\n2,,\r\n]')).toEqual({ line: 3, message: invalid })
    expect(pasteRefusal('[{"a": 1},\n{"b": 2]')).toEqual({ line: 2, message: invalid })
    expect(pasteRefusal("[\n{'name': 'A'}]")).toEqual({ line: 2, message: invalid })
    // A raw tab inside a string, which JSON only takes escaped.
    expect(pasteRefusal('[\n"A\tB"]')).toEqual({ line: 2, message: invalid })
  })

  it('isn’t fooled by brackets and escaped quotes inside strings', () => {
    expect(pasteRefusal('[{"name": "A \\"[x]\\" {"},\n{"b" 2}]')).toEqual({
      line: 2,
      message: invalid,
    })
  })
})
