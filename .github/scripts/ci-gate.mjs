// Whether a release tag may go to prod (server ADR 0035 §3), for
// server-deploy.yml. The CI run for the tag's commit on main must have passed,
// with every job that tests what a release ships: CI skips the jobs a commit
// doesn't touch, and still passes. A run still going gets 20 minutes, and
// anything else refuses. An annotated tag
// with a `Conformance-Override: <reason>` trailer skips the check, and the
// reason goes into the job summary.
//
// Usage: node ci-gate.mjs   (in Actions, on a tag, with GH_TOKEN set)
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const LIMIT_MINUTES = 20
const POLL_MINUTES = 0.5

// By their names in ci.yml, the only thing the API gives. A test compares them.
export const RELEASE_JOBS = [
  'server: format, lint, build, test',
  'server: database (Postgres 18, PgBouncer)',
  'conformance: the remote store against the server image',
  'api-proxy: format, lint, types, test',
]

// The reason in the tag's trailer, or '' for no override.
export const overrideReason = (tag, cwd, trailer = 'Conformance-Override') => {
  const read = (format) =>
    execFileSync('git', ['for-each-ref', `--format=${format}`, `refs/tags/${tag}`], {
      cwd,
      encoding: 'utf8',
    }).trim()
  // For a lightweight tag, git would give the trailers of its commit.
  if (read('%(objecttype)') !== 'tag') return ''
  return read(`%(contents:trailers:key=${trailer},valueonly,unfold)`)
}

// Why the commit can't ship, or null if it can. `latestRun` fetches its CI run,
// with its jobs once it has passed. The client's release and the staging smoke
// wait on other runs, so they name theirs.
export const refusal = async (
  latestRun,
  wait = sleep,
  { what = 'CI', jobs = RELEASE_JOBS, limit = LIMIT_MINUTES } = {},
) => {
  for (let minutes = 0; ; minutes += POLL_MINUTES) {
    // A failed call counts as a run still going: the next poll tries again.
    const run = await latestRun().catch((error) => ({
      status: 'unreadable',
      html_url: error.message,
    }))
    if (!run) return `No ${what} run on main for this commit.`
    if (run.status === 'completed') {
      if (run.conclusion !== 'success')
        return `${what} ended with ${run.conclusion}: ${run.html_url}`
      const passed = run.jobs.filter((job) => job.conclusion === 'success').map((job) => job.name)
      const missing = jobs.filter((name) => !passed.includes(name))
      if (missing.length === 0) return null
      return `${what} passed without running ${missing.join('; ')}. Tag a commit that ran them: ${run.html_url}`
    }
    if (minutes >= limit) {
      return `${what} is still ${run.status} after ${limit} minutes: ${run.html_url}`
    }
    console.log(`${what} is ${run.status}: ${run.html_url}`)
    await wait(POLL_MINUTES * 60_000)
  }
}

// A read of the repo's Actions API.
export const actions = (path) =>
  JSON.parse(
    execFileSync('gh', ['api', `repos/${process.env.GITHUB_REPOSITORY}/actions/${path}`], {
      encoding: 'utf8',
    }),
  )

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REF_NAME, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env
  const reason = overrideReason(GITHUB_REF_NAME)
  if (reason) {
    appendFileSync(GITHUB_STEP_SUMMARY, `CI check overridden by ${GITHUB_REF_NAME}: ${reason}\n\n`)
    console.log('::warning::CI check overridden by the tag. The reason is in the job summary.')
    process.exit(0)
  }
  const refused = await refusal(async () => {
    const [run] = actions(
      `workflows/ci.yml/runs?event=push&branch=main&head_sha=${GITHUB_SHA}`,
    ).workflow_runs
    if (run?.conclusion !== 'success') return run
    return { ...run, jobs: actions(`runs/${run.id}/jobs?per_page=100`).jobs }
  })
  if (refused) {
    console.log(`::error::${refused}`)
    process.exit(1)
  }
  console.log('CI passed on this commit.')
}
