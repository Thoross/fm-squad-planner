// Whether a client-v* tag may go to prod, and which build it ships (client ADRs
// 0011 §3 and 0020 §8), for client-release.yml. Two checks:
//
// - The tagged commit's staging smoke must have passed. One still going gets 20
//   minutes. An annotated tag with a `Smoke-Override: <reason>` trailer skips
//   this check only, and the reason goes into the job summary.
// - A CI run for the commit must have deployed its client build to staging, and
//   still have the artifact. The run's id goes to $GITHUB_OUTPUT as `run_id`.
//
// Usage: node client-gate.mjs   (in Actions, on a tag, with GH_TOKEN set)
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { actions, overrideReason, refusal } from './ci-gate.mjs'

// By their names in the workflows. A test compares them.
export const DEPLOY_JOB = 'client: deploy staging'
export const SMOKE_JOB = 'Smoke test staging'
export const ARTIFACT = 'client-build'

// The run whose build staging got, from a commit's CI runs, newest first. A
// manual run that deployed nothing is passed over.
export const stagedBuild = (runs) => {
  const run = runs.find(({ jobs }) =>
    jobs.some((job) => job.name === DEPLOY_JOB && job.conclusion === 'success'),
  )
  if (!run) {
    return {
      refused: "CI on main didn't deploy a client build for this commit. Tag one that staging got.",
    }
  }
  if (!run.artifacts.some((artifact) => artifact.name === ARTIFACT && !artifact.expired)) {
    return { refused: `The client build has expired. Tag a newer commit: ${run.html_url}` }
  }
  return { runId: run.id }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_OUTPUT, GITHUB_REF_NAME, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env
  const runsOf = (workflow) =>
    actions(`workflows/${workflow}/runs?branch=main&head_sha=${GITHUB_SHA}`).workflow_runs
  const jobsOf = (run) => actions(`runs/${run.id}/jobs?per_page=100`).jobs
  const refuse = (reason) => {
    console.log(`::error::${reason}`)
    process.exit(1)
  }

  const reason = overrideReason(GITHUB_REF_NAME, undefined, 'Smoke-Override')
  if (reason) {
    appendFileSync(
      GITHUB_STEP_SUMMARY,
      `Smoke check overridden by ${GITHUB_REF_NAME}: ${reason}\n\n`,
    )
    console.log('::warning::Smoke check overridden by the tag. The reason is in the job summary.')
  } else {
    const refused = await refusal(
      async () => {
        const [run] = runsOf('staging-smoke.yml')
        return run?.conclusion === 'success' ? { ...run, jobs: jobsOf(run) } : run
      },
      undefined,
      { what: 'Staging smoke', jobs: [SMOKE_JOB] },
    )
    if (refused) refuse(refused)
    console.log('The staging smoke passed on this commit.')
  }

  const { refused, runId } = stagedBuild(
    runsOf('ci.yml').map((run) => ({
      ...run,
      jobs: jobsOf(run),
      artifacts: actions(`runs/${run.id}/artifacts?name=${ARTIFACT}`).artifacts,
    })),
  )
  if (refused) refuse(refused)
  appendFileSync(GITHUB_OUTPUT, `run_id=${runId}\n`)
}
