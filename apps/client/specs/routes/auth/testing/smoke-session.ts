import path from 'node:path'

/** The smoke's `Authorization` header, for the clean-up. Git-ignored, and never uploaded by CI. */
export const SESSION_FILE = path.resolve(import.meta.dirname, '../../../../test-results/session')
