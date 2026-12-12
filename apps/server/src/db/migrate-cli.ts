// `npm run migrate`. Only wiring lives here, so it is left out of coverage. The
// work is migrateFromEnv in migrate.ts, which the specs cover.
import { errorMessage } from '../utils/errorMessage.js'
import { migrateFromEnv } from './migrate.js'

try {
  await migrateFromEnv(process.env, (line) => console.log(line))
} catch (error) {
  console.error(errorMessage(error))
  process.exit(1)
}
