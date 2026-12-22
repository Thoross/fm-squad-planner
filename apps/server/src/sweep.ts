// The sweep job's process entrypoint (ADR 0024 §5): the image runs it with
// `node dist/sweep.js`, as sweeper and with the sweep's own bundle. Only
// wiring lives here, so it is left out of coverage. src/sweep/index.ts is
// the sweep, and the specs cover it.
import { withBundle } from './bundle.js'
import { logger } from './logger/index.js'
import { runSweep } from './sweep/index.js'

let ok = false
try {
  ok = await runSweep(withBundle(process.env), logger)
} catch {
  // runSweep catches its own failures. A bad bundle fails before it runs.
  logger.error('the secret bundle is unreadable', { kind: 'config' })
}
// A non-zero exit is how Cloud Run counts the execution as failed (ADR 0026 §6).
process.exit(ok ? 0 : 1)
