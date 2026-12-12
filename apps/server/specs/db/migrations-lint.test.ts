import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { MIGRATIONS_DIR } from '@/db/migrate.ts'

// Expand/contract (ADR 0024 §3): a migration must be safe for the revision that is
// running while it applies. These statements break that, so they are allowed only
// in a file whose first line is `-- migrate: contract`, which the release that
// removes the old code must carry. This is a lint for the common cases. Review
// still applies.
const DESTRUCTIVE = [
  /\bdrop\s+(table|column|index|constraint|policy|function|type|schema)\b/i,
  /\brename\b/i,
  /\balter\s+column\b[^;]*\btype\b/i,
  /\bset\s+not\s+null\b/i,
]
const CONTRACT_MARKER = '-- migrate: contract'

describe('expand/contract lint', () => {
  it('flags destructive statements outside a contract migration', async () => {
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql'))
    const offenders: string[] = []
    for (const name of files) {
      const sql = await readFile(path.join(MIGRATIONS_DIR, name), 'utf8')
      if (sql.split('\n')[0]!.trim() === CONTRACT_MARKER) continue
      const stripped = sql.replace(/--.*$/gm, '')
      if (DESTRUCTIVE.some((pattern) => pattern.test(stripped))) offenders.push(name)
    }
    expect(offenders).toEqual([])
  })

  it('detects a destructive statement in a test fixture', () => {
    const sql = 'alter table t drop column c;'
    expect(DESTRUCTIVE.some((pattern) => pattern.test(sql))).toBe(true)
  })
})
