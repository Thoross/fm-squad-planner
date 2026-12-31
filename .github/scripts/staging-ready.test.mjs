import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { APPS, runsToLastDeploy, stateOf } from './staging-ready.mjs'

const [client, api] = APPS

// Commits are numbered in the order they landed on main.
const deployOf =
  (app) =>
  (sha, conclusion, { at = sha, status = 'completed' } = {}) => ({
    head_sha: sha,
    status,
    jobs: [{ name: app.job, status, conclusion, completed_at: at }],
  })
const state = (app, sha, runs, changed = []) =>
  stateOf(app, sha, runs, {
    isInHistory: (other) => other <= sha,
    changedSince: (other) => changed.some((commit) => commit > other && commit <= sha),
  })

for (const app of APPS) {
  const run = deployOf(app)

  test(`${app.name}: ready once the commit is deployed`, () => {
    assert.equal(state(app, '2', [run('2', 'success'), run('1', 'success')], ['1', '2']), 'ready')
  })

  test(`${app.name}: ready on an older deploy when nothing changed since`, () => {
    // Cancelled, as CI's queue does to a run when a newer push lands.
    assert.equal(state(app, '2', [run('2', 'cancelled'), run('1', 'success')], ['1']), 'ready')
  })

  test(`${app.name}: waits for an earlier commit's change still deploying`, () => {
    const runs = [
      run('3', 'skipped'),
      run('2', null, { status: 'in_progress' }),
      run('1', 'success'),
    ]
    assert.equal(state(app, '3', runs, ['1', '2']), 'waiting')
  })

  test(`${app.name}: waits for a run GitHub hasn't started`, () => {
    assert.equal(state(app, '2', [run('1', 'success')], ['1', '2']), 'waiting')
  })

  test(`${app.name}: refuses once the commit's deploy has failed`, () => {
    const runs = [run('2', 'failure'), run('1', 'success')]
    assert.match(state(app, '2', runs, ['1', '2']), /older than this commit.*by hand on main/)
  })

  test(`${app.name}: finds a deploy behind pages of runs that deployed nothing`, () => {
    const page = Array.from({ length: 20 }, () => run('2', 'skipped'))
    const pages = [page, page, [run('1', 'success')], page]
    const runs = runsToLastDeploy(app, (number) => pages[number - 1])
    assert.equal(runs.length, 41)
    assert.equal(state(app, '2', runs), 'ready')
  })

  test(`${app.name}: says so when no run deployed it`, () => {
    const page = Array.from({ length: 20 }, () => run('2', 'skipped'))
    const runs = runsToLastDeploy(app, () => page)
    assert.match(state(app, '2', runs), /None of the last 100 runs.*by hand on main/)
  })
}

test('a newer client refuses, and a newer API is fine', () => {
  const runs = (app) => [deployOf(app)('2', 'success'), deployOf(app)('1', 'success')]
  assert.match(state(client, '1', runs(client), ['1', '2']), /newer client/)
  assert.equal(state(api, '1', runs(api), ['1', '2']), 'ready')
})

test('the last deploy counts, not the newest commit', () => {
  const run = deployOf(client)
  const runs = [run('2', 'success', { at: '2' }), run('1', 'success', { at: '3' })]
  assert.equal(state(client, '1', runs, ['1', '2']), 'ready')
})

// A renamed job would have every smoke refused.
test('the workflows have both deploy jobs', () => {
  const read = (file) => readFileSync(new URL(`../workflows/${file}`, import.meta.url), 'utf8')
  assert.ok(read(client.workflow).includes(`name: '${client.job}'`))
  assert.ok(
    read(api.workflow).includes(
      "name: Deploy ${{ github.ref_type == 'tag' && 'prod' || 'staging' }}",
    ),
  )
})
