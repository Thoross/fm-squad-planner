import { logger } from './logger/index.js'

// Placeholder for the daily sweep job (ADR 0024 §5). The image runs it with
// `node dist/sweep.js`. It does nothing until the sweep is written, and it
// exits cleanly so a scheduled run is not a failure.
logger.info('sweep placeholder: nothing to sweep')
