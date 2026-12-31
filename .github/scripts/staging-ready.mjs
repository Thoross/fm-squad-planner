// Waits until staging runs this commit, for staging-smoke.yml, which calls it
// before the smoke and again after it. A smoke that is re-run later, or that a
// newer deploy overtakes, would otherwise answer for a build it never tested.
//
// It asks what was deployed last, not how the commit's own runs ended: a commit
// that touches one app is tested with whatever staging has of the other.
//
// - Neither app may be older than the commit: nothing in it still to deploy.
// - The client may not be newer either, because the client is what a client-v*
//   tag ships. A newer API is fine: prod releases the API on its own.
//
// Usage: node staging-ready.mjs   (in Actions, on main, with GH_TOKEN set and
// main's whole history checked out)
import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { actions } from './ci-gate.mjs'

// `outputs` are the lines of changes.sh that say the app has changed.
export const APPS = [
  {
    name: 'client',
    workflow: 'ci.yml',
    job: 'client: deploy staging',
    outputs: ['client'],
    redeploy: 'Run CI by hand on main with `deploy` ticked.',
    newerIsFine: false,
  },
  {
    name: 'API',
    workflow: 'server-deploy.yml',
    job: 'Deploy staging',
    outputs: ['server', 'api_proxy'],
    redeploy: 'Run Server deploy by hand on main.',
    newerIsFine: true,
  },
]
const LIMIT_MINUTES = 45
const PAGES = 5
const PAGE_SIZE = 20

// The latest runs, back to a page with a successful deploy: a run that deployed
// nothing counts too, so the last deploy can be far down. `readPage` gives one
// page of runs with their jobs.
export const runsToLastDeploy = (app, readPage) => {
  const runs = []
  for (let page = 1; page <= PAGES; page += 1) {
    const found = readPage(page)
    runs.push(...found)
    const deployed = found.some((run) =>
      run.jobs.some((job) => job.name === app.job && job.conclusion === 'success'),
    )
    if (deployed || found.length < PAGE_SIZE) break
  }
  return runs
}

// Where one app is, from its workflow's latest runs on main with their jobs:
// 'ready', 'waiting', or a sentence saying why it never will be.
export const stateOf = (app, sha, runs, { isInHistory, changedSince }) => {
  const deploys = runs.flatMap((run) =>
    run.jobs.filter((job) => job.name === app.job).map((job) => ({ ...job, sha: run.head_sha })),
  )
  if (deploys.some((job) => job.status === 'in_progress')) return 'waiting'
  const [last] = deploys
    .filter((job) => job.conclusion === 'success')
    .sort((a, b) => b.completed_at.localeCompare(a.completed_at))
  if (last && !isInHistory(last.sha)) {
    return app.newerIsFine
      ? 'ready'
      : `Staging has a newer ${app.name}, from ${last.sha}. This commit can't be tested there now.`
  }
  if (last && !changedSince(last.sha, app.outputs)) return 'ready'
  // With this commit's run over and none going, nothing is left to deploy it.
  const over = runs.every((run) => run.status === 'completed')
  if (!over || !runs.some((run) => run.head_sha === sha)) return 'waiting'
  // By hand, not a re-run: the change may be an earlier commit's, whose run was
  // cancelled in CI's queue, and this commit's own run would skip the deploy.
  return last
    ? `The ${app.name} on staging is older than this commit. ${app.redeploy}`
    : `None of the last ${runs.length} runs deployed the ${app.name} to staging. ${app.redeploy}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_SHA } = process.env
  const git = {
    // A commit newer than the checkout is unknown to git, which also fails.
    isInHistory: (sha) =>
      spawnSync('git', ['merge-base', '--is-ancestor', sha, GITHUB_SHA]).status === 0,
    changedSince: (sha, outputs) => {
      const script = fileURLToPath(new URL('changes.sh', import.meta.url))
      const lines = execFileSync(script, [sha], { encoding: 'utf8' }).split('\n')
      return outputs.some((output) => lines.includes(`${output}=true`))
    },
  }
  // A finished run's jobs only change when it is re-run, which moves updated_at.
  const finished = new Map()
  const jobsOf = (run) => {
    const key = `${run.id} ${run.updated_at}`
    if (run.status === 'completed' && finished.has(key)) return finished.get(key)
    const { jobs } = actions(`runs/${run.id}/jobs?per_page=100`)
    if (run.status === 'completed') finished.set(key, jobs)
    return jobs
  }
  const check = (app) => {
    try {
      // `branch=main` leaves out a server-v* tag's run, which is prod's.
      const path = `workflows/${app.workflow}/runs?branch=main&per_page=${PAGE_SIZE}`
      const runs = runsToLastDeploy(app, (page) =>
        actions(`${path}&page=${page}`).workflow_runs.map((run) => ({ ...run, jobs: jobsOf(run) })),
      )
      return stateOf(app, GITHUB_SHA, runs, git)
    } catch (error) {
      console.log(`Couldn't read the ${app.name}'s deploys: ${error.message}`)
      return 'waiting'
    }
  }
  const refuse = (reason) => {
    console.log(`::error::${reason}`)
    process.exit(1)
  }

  for (let minutes = 0; ; minutes += 1) {
    const states = APPS.map((app) => [app.name, check(app)])
    const refused = states.find(([, state]) => state !== 'ready' && state !== 'waiting')
    if (refused) refuse(refused[1])
    const waiting = states.filter(([, state]) => state === 'waiting').map(([name]) => name)
    if (waiting.length === 0) break
    if (minutes >= LIMIT_MINUTES) {
      refuse(`Staging didn't get the ${waiting.join(' and ')} in ${LIMIT_MINUTES} minutes.`)
    }
    console.log(`Waiting for the ${waiting.join(' and ')}.`)
    await sleep(60_000)
  }
  console.log('Staging runs this commit.')
}
