import pg from 'pg'

// A suspended Neon compute refuses every connection with SQLSTATE 53000 (Neon's
// plans FAQ). pg rejects pool.connect() with a DatabaseError carrying the
// server's code and text. Neon does not document the text, so these are what is
// known or expected of it.
const neonRefusal = (message: string) => {
  const error = new pg.DatabaseError(message, message.length, 'error')
  error.code = '53000'
  return error
}

export const computeQuotaError = () =>
  neonRefusal(
    'Your account or project has exceeded the compute time quota. Upgrade your plan to increase limits.',
  )

// The wording reported by Neon users on hitting the 5 GB cap.
export const transferQuotaError = () =>
  neonRefusal(
    'Your project has exceeded the data transfer quota. Upgrade your plan to increase limits.',
  )

// A 53000 whose text names no quota.
export const unnamedQuotaError = () => neonRefusal('Your account or project has exceeded the quota')
