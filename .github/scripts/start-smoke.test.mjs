import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./start-smoke.sh', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'start-smoke-'))
after(() => rmSync(dir, { recursive: true }))

// Runs the script with a `gh` that logs its calls and answers `gh run view`
// with the shell command `view`.
const start = (event, view) => {
  const log = join(dir, 'calls')
  writeFileSync(log, '')
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh\necho "$1 $2" >> '${log}'\ncase "$2" in list) echo 7 ;; view) ${view} ;; esac\n`,
    { mode: 0o755 },
  )
  const { status } = spawnSync(script, {
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_EVENT_NAME: event,
      GITHUB_REPOSITORY: 'a/b',
      GITHUB_SHA: 'c',
    },
  })
  return { ok: status === 0, calls: readFileSync(log, 'utf8').trim().split('\n') }
}

test('a manual run starts a new smoke', () => {
  assert.deepEqual(start('workflow_dispatch', 'exit 1'), { ok: true, calls: ['workflow run'] })
})

test("a re-run deploy re-runs its commit's finished smoke, and leaves a waiting one", () => {
  const calls = ['run list', 'run view']
  assert.deepEqual(start('push', 'echo completed'), { ok: true, calls: [...calls, 'run rerun'] })
  assert.deepEqual(start('push', 'echo in_progress'), { ok: true, calls })
})

test('a failed status call fails the script', () => {
  assert.equal(start('push', 'exit 1').ok, false)
})
