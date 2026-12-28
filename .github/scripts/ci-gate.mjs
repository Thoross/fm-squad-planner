// Whether a release tag may go to prod (server ADR 0035 §3), for
// server-deploy.yml. The CI run for the tag's commit on main must have passed:
// one still going gets 20 minutes, and anything else refuses. An annotated tag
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

// The reason in the tag's trailer, or '' for no override.
export const overrideReason = (tag, cwd) => {
  const read = (format) =>
    execFileSync('git', ['for-each-ref', `--format=${format}`, `refs/tags/${tag}`], {
      cwd,
      encoding: 'utf8',
    }).trim()
  // For a lightweight tag, git would give the trailers of its commit.
  if (read('%(objecttype)') !== 'tag') return ''
  return read('%(contents:trailers:key=Conformance-Override,valueonly,unfold)')
}

// Why the commit can't ship, or null if it can. `latestRun` fetches its CI run.
export const refusal = async (latestRun, wait = sleep) => {
  for (let minutes = 0; ; minutes += POLL_MINUTES) {
    // A failed call counts as a run still going: the next poll tries again.
    const run = await latestRun().catch((error) => ({
      status: 'unreadable',
      html_url: error.message,
    }))
    if (!run) return 'No CI run on main for this commit.'
    if (run.status === 'completed') {
      return run.conclusion === 'success'
        ? null
        : `CI ended with ${run.conclusion}: ${run.html_url}`
    }
    if (minutes >= LIMIT_MINUTES) {
      return `CI is still ${run.status} after ${LIMIT_MINUTES} minutes: ${run.html_url}`
    }
    console.log(`CI is ${run.status}: ${run.html_url}`)
    await wait(POLL_MINUTES * 60_000)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REF_NAME, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env
  const reason = overrideReason(GITHUB_REF_NAME)
  if (reason) {
    appendFileSync(GITHUB_STEP_SUMMARY, `CI check overridden by ${GITHUB_REF_NAME}: ${reason}\n\n`)
    console.log('::warning::CI check overridden by the tag. The reason is in the job summary.')
    process.exit(0)
  }
  const runs = `repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=${GITHUB_SHA}`
  const refused = await refusal(
    async () =>
      JSON.parse(execFileSync('gh', ['api', runs], { encoding: 'utf8' })).workflow_runs[0],
  )
  if (refused) {
    console.log(`::error::${refused}`)
    process.exit(1)
  }
  console.log('CI passed on this commit.')
}
