import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vite-plus/test'

const srcDir = fileURLToPath(new URL('../src/', import.meta.url))

// Vitest only runs specs/, so a test written under src/ would be skipped
// silently. This makes that mistake fail instead.
describe('test layout', () => {
  it('keeps every test under specs/, none under src/', async () => {
    const entries = await readdir(srcDir, { recursive: true })
    const strays = entries.filter((name) => /\.(test|spec)\.ts$/.test(name))
    expect(strays.map((name) => path.join('src', name))).toEqual([])
  })
})
