import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { BUNDLE_PATH, withBundle } from '@/bundle.ts'

const dir = mkdtempSync(join(tmpdir(), 'bundle-'))

function bundleFile(name: string, text: string): string {
  const path = join(dir, name)
  writeFileSync(path, text)
  return path
}

describe('withBundle', () => {
  it('reads the file Cloud Run mounts', () => {
    expect(BUNDLE_PATH).toBe('/secrets/bundle.json')
  })

  it('leaves the environment alone when there is no bundle', () => {
    const env = { PORT: '8080' }
    expect(withBundle(env, join(dir, 'missing.json'))).toBe(env)
  })

  it('lays the bundle over the environment, so a secret beats the env file', () => {
    const path = bundleFile('ok.json', '{"DATABASE_URL":"postgres://app","ORIGIN_SECRET":"new"}')
    expect(withBundle({ PORT: '8080', ORIGIN_SECRET: 'old' }, path)).toEqual({
      PORT: '8080',
      DATABASE_URL: 'postgres://app',
      ORIGIN_SECRET: 'new',
    })
  })

  it.each([
    ['an array', '["postgres://app"]'],
    ['null', 'null'],
    ['a string', '"postgres://app"'],
    ['a non-string value', '{"READ_BYTES_PER_DAY":1}'],
  ])('refuses %s', (_, text) => {
    const path = bundleFile('bad.json', text)
    expect(() => withBundle({}, path)).toThrow(`${path} is not a JSON object of strings`)
  })

  it('refuses a file that is not JSON', () => {
    expect(() => withBundle({}, bundleFile('broken.json', '{'))).toThrow(SyntaxError)
  })

  it('throws when the file exists but cannot be read', () => {
    expect(() => withBundle({}, dir)).toThrow(/EISDIR/)
  })
})
