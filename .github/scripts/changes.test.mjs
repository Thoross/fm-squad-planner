import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./changes.sh', import.meta.url))
const repo = mkdtempSync(join(tmpdir(), 'changes-'))
after(() => rmSync(repo, { recursive: true }))
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
}
const run = (command, ...args) =>
  execFileSync(command, args, { cwd: repo, env, encoding: 'utf8' }).trim()
run('git', 'init', '-q')
run('git', 'commit', '-q', '--allow-empty', '-m', 'base')

// The packages that run for a commit adding only this file.
const runsFor = (path) => {
  const file = join(repo, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, 'x')
  run('git', 'add', '-A')
  run('git', 'commit', '-q', '-m', path)
  return run(script, 'HEAD^')
    .split('\n')
    .filter((line) => line.endsWith('=true'))
    .map((line) => line.slice(0, -'=true'.length))
}

// Each of these merges builds an image a release tag can ship, with the proxy.
for (const path of ['apps/server/src/a.ts', 'apps/api-proxy/src/a.ts']) {
  test(`${path} runs everything a release ships`, () => {
    assert.deepEqual(runsFor(path), ['server', 'api_proxy', 'conformance'])
  })
}

test('a shared change runs its consumers and everything a release ships', () => {
  assert.deepEqual(runsFor('packages/shared/src/a.ts'), [
    'shared',
    'design_system',
    'client',
    'server',
    'api_proxy',
    'conformance',
  ])
})

test('a client change runs the client and conformance', () => {
  assert.deepEqual(runsFor('apps/client/src/a.ts'), ['client', 'conformance'])
})

test('docs run nothing', () => {
  assert.deepEqual(runsFor('apps/server/docs/a.md'), [])
})
