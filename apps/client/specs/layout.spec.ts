// Every test lives under specs/, mirroring the path of the code it covers.
// Vitest and Playwright only look in specs/, so a test written anywhere else
// would never run; this fails instead of letting it go quiet.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const root = path.resolve(import.meta.dirname, '..')
const TEST_FILE = /\.(test|spec|e2e|smoke)\.[jt]s$/

function testFilesUnder(dir: string): string[] {
  return readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => TEST_FILE.test(file))
    .map((file) => path.join(dir, file).split(path.sep).join('/'))
}

describe('test layout', () => {
  it.each(['src', 'eslint-rules'])('keeps no tests under %s/', (dir) => {
    expect(testFilesUnder(dir)).toEqual([])
  })
})
