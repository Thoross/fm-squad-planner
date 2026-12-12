// Paste (ADR 0022 §4): pasted text becomes `pasted.json` for the JSON adapter,
// with one wrapping code fence stripped first and nothing else cleaned up.
import { describe, expect, it } from 'vite-plus/test'
import { pastedFile } from '#lib/import/paste.ts'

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

  it('leaves an unclosed fence', async () => {
    expect(await read('```json\n[1]')).toBe('```json\n[1]')
  })
})
