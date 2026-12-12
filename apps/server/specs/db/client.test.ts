import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vite-plus/test'
import * as client from '@/db/client.ts'
import { createDb } from '@/db/client.ts'

const srcDir = fileURLToPath(new URL('../../src/', import.meta.url))

// Lists every .ts file under src/, excluding tests.
const sourceFiles = async (dir: string): Promise<string[]> => {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await sourceFiles(full)))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) out.push(full)
  }
  return out
}

describe('the data layer surface', () => {
  it('exports only createDb, so the pool cannot be reached from outside', () => {
    expect(Object.keys(client).sort()).toEqual(['createDb'])
  })

  it('is the only runtime module that imports pg', async () => {
    // migrate.ts is the owner-role migration tool. It is not a runtime path.
    const allowed = new Set([
      path.join(srcDir, 'db', 'client.ts'),
      path.join(srcDir, 'db', 'migrate.ts'),
    ])
    const importers: string[] = []
    for (const file of await sourceFiles(srcDir)) {
      if (/from ['"]pg['"]/.test(await readFile(file, 'utf8')) && !allowed.has(file)) {
        importers.push(path.relative(srcDir, file))
      }
    }
    expect(importers).toEqual([])
  })

  it('rejects a user id that is not a UUID before running any SQL', async () => {
    // The URL points nowhere: the check must fail before a connection is attempted.
    const db = createDb('postgres://nobody:nothing@127.0.0.1:1/none')
    await expect(db.withUser('not-a-uuid', async () => 1)).rejects.toThrow(TypeError)
    await db.close()
  })
})
