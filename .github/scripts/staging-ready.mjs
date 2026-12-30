// Waits until staging runs this commit, for staging-smoke.yml: the CI run that
// deploys the client and the Server deploy run must both have passed. Either
// one skips its deploy, and still passes, when the commit doesn't touch its app.
//
// Usage: node staging-ready.mjs   (in Actions, on main, with GH_TOKEN set)
import { actions, refusal } from './ci-gate.mjs'

// A push waits its turn behind the runs already going on main.
const limit = 45

for (const [what, workflow] of [
  ['CI', 'ci.yml'],
  ['Server deploy', 'server-deploy.yml'],
]) {
  const refused = await refusal(
    async () => {
      // `branch=main` leaves out a server-v* tag's run, which is prod's.
      const [run] = actions(
        `workflows/${workflow}/runs?branch=main&head_sha=${process.env.GITHUB_SHA}`,
      ).workflow_runs
      // GitHub may not have started it yet, so ask again.
      if (!run) throw new Error(`no ${what} run yet`)
      return { ...run, jobs: [] }
    },
    undefined,
    { what, jobs: [], limit },
  )
  if (refused) {
    console.log(`::error::${refused}`)
    process.exit(1)
  }
}
console.log('Staging runs this commit.')
