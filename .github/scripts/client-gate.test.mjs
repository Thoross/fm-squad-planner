import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ARTIFACT, DEPLOY_JOB, SMOKE_JOB, stagedBuild } from './client-gate.mjs'

const run = (id, deploy, artifacts = [{ name: ARTIFACT, expired: false }]) => ({
  id,
  html_url: `https://github.test/runs/${id}`,
  jobs: [{ name: DEPLOY_JOB, conclusion: deploy }],
  artifacts,
})

test('ships the build of the newest run that deployed staging', () => {
  const runs = [run(3, 'skipped'), run(2, 'success'), run(1, 'success')]
  assert.deepEqual(stagedBuild(runs), { runId: 2 })
})

for (const conclusion of ['skipped', 'failure', 'cancelled', null]) {
  test(`refuses a commit whose staging deploy ended with ${conclusion}`, () => {
    assert.match(stagedBuild([run(1, conclusion)]).refused, /didn't deploy a client build/)
  })
}

test('refuses a commit with no CI run', () => {
  assert.match(stagedBuild([]).refused, /didn't deploy a client build/)
})

test('refuses an expired or missing artifact, naming the run', () => {
  for (const artifacts of [[], [{ name: ARTIFACT, expired: true }]]) {
    assert.match(stagedBuild([run(7, 'success', artifacts)]).refused, /expired.*runs\/7/)
  }
})

// The API gives only names, so a rename in a workflow would refuse every tag.
test('the job and artifact names are the workflows’ own', () => {
  const read = (file) => readFileSync(new URL(`../workflows/${file}`, import.meta.url), 'utf8')
  assert.ok(read('ci.yml').includes(`name: '${DEPLOY_JOB}'`))
  assert.ok(read('ci.yml').includes(`name: ${ARTIFACT}\n`))
  assert.ok(read('staging-smoke.yml').includes(`name: ${SMOKE_JOB}\n`))
})
