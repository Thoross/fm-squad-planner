import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { overrideReason, refusal, RELEASE_JOBS } from './ci-gate.mjs'

const url = 'https://github.com/o/r/actions/runs/1'
const jobs = RELEASE_JOBS.map((name) => ({ name, conclusion: 'success' }))
const run = (status, conclusion = null) => ({ status, conclusion, html_url: url, jobs })

// Answers each poll with the next run, then repeats the last. Counts the
// minutes waited instead of waiting them.
const poll = async (...runs) => {
  let minutes = 0
  const result = await refusal(async () => (runs.length > 1 ? runs.shift() : runs[0]), {
    wait: async (ms) => {
      minutes += ms / 60_000
    },
  })
  return { result, minutes }
}

test('a green run passes without waiting', async () => {
  assert.deepEqual(await poll(run('completed', 'success')), { result: null, minutes: 0 })
})

test('no run refuses without waiting', async () => {
  const { result, minutes } = await poll(undefined)
  assert.match(result, /no CI run/i)
  assert.equal(minutes, 0)
})

for (const conclusion of ['failure', 'cancelled', 'timed_out']) {
  test(`a ${conclusion} run refuses and names its URL`, async () => {
    const { result, minutes } = await poll(run('completed', conclusion))
    assert.ok(result.includes(conclusion) && result.includes(url), result)
    assert.equal(minutes, 0)
  })
}

for (const name of RELEASE_JOBS) {
  test(`a green run that skipped "${name}" refuses and names it`, async () => {
    const skipped = jobs.map((job) => (job.name === name ? { name, conclusion: 'skipped' } : job))
    const { result } = await poll({ ...run('completed', 'success'), jobs: skipped })
    assert.ok(result.includes(name) && result.includes(url), result)
  })
}

test('a green run without one of the jobs refuses', async () => {
  const { result } = await poll({ ...run('completed', 'success'), jobs: jobs.slice(1) })
  assert.ok(result.includes(RELEASE_JOBS[0]), result)
})

// A job renamed only in ci.yml would have every release refused.
test('ci.yml has every job the gate asks for', () => {
  const ci = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8')
  for (const name of RELEASE_JOBS) assert.ok(ci.includes(`name: '${name}'`), name)
})

test('a queued run is polled until it passes', async () => {
  const { result, minutes } = await poll(
    run('queued'),
    run('in_progress'),
    run('completed', 'success'),
  )
  assert.equal(result, null)
  assert.ok(minutes > 0)
})

test('a run that fails while polled refuses', async () => {
  const { result } = await poll(run('in_progress'), run('completed', 'failure'))
  assert.ok(result.includes(url), result)
})

test('a run still going after 20 minutes refuses and names its URL', async () => {
  const { result, minutes } = await poll(run('in_progress'))
  assert.equal(minutes, 20)
  assert.ok(result.includes(url), result)
})

// A failed call to GitHub, thrown when it is its turn to answer.
const pollFailing = async (failures) => {
  let calls = 0
  let minutes = 0
  const result = await refusal(
    async () => {
      calls += 1
      if (calls <= failures) throw new Error('HTTP 502')
      return run('completed', 'success')
    },
    {
      wait: async (ms) => {
        minutes += ms / 60_000
      },
    },
  )
  return { result, minutes }
}

test('a failed call to GitHub is tried again at the next poll', async () => {
  assert.deepEqual(await pollFailing(1), { result: null, minutes: 0.5 })
})

test('calls that keep failing refuse after 20 minutes and say why', async () => {
  const { result, minutes } = await pollFailing(Infinity)
  assert.equal(minutes, 20)
  assert.match(result, /HTTP 502/)
})

const repo = mkdtempSync(join(tmpdir(), 'ci-gate-'))
after(() => rmSync(repo, { recursive: true }))
// Not the developer's own config, which may sign tags.
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
}
const git = (...args) => execFileSync('git', args, { cwd: repo, env })
git('init', '-q')
git('commit', '-q', '--allow-empty', '-m', 'feat: x', '-m', 'Conformance-Override: on the commit')

test('an annotated tag gives its reason', () => {
  git('tag', '-a', 'v1', '-m', 'v1', '-m', 'Conformance-Override: Kinde is down')
  assert.equal(overrideReason('v1', 'Conformance-Override', repo), 'Kinde is down')
  // Each release has its own trailer, and one never answers for the other.
  assert.equal(overrideReason('v1', 'Smoke-Override', repo), '')
})

test('a lightweight tag gives none, whatever its commit says', () => {
  git('tag', 'v2')
  assert.equal(overrideReason('v2', 'Conformance-Override', repo), '')
})

test('an empty reason gives none', () => {
  git('tag', '-a', 'v3', '-m', 'v3', '-m', 'Conformance-Override:  ')
  assert.equal(overrideReason('v3', 'Conformance-Override', repo), '')
})

test('an annotated tag without the trailer gives none', () => {
  git('tag', '-a', 'v4', '-m', 'v4', '-m', 'Mentions Conformance-Override: in passing\nonly.')
  assert.equal(overrideReason('v4', 'Conformance-Override', repo), '')
})
