// A signed-in caller of the full app: a fresh Kinde subject with a token from
// the local test issuer, and a request helper that sends the headers a real
// call through the Worker carries. The users row appears on the first call,
// as it does in an environment.

import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import type { Db } from '@/db/client.ts'
import { apiHeaders, appWithIssuer } from './authedApp.ts'
import type { TestIssuer } from './testIssuer.ts'

export interface SignedIn {
  subject: string
  call: (
    path: string,
    init?: { method?: string; body?: unknown; headers?: Record<string, string> },
  ) => Promise<Response>
  // The caller's users.id, read as the owner once the first call has made it.
  userId: (owner: pg.Client) => Promise<string>
}

// Pass `subject` to sign an existing caller in again, against another Db.
// `options` reaches the app as appWithIssuer takes it, and `claims` the token.
export const signIn = async (
  db: Db,
  issuer: TestIssuer,
  subject = `kp_${randomUUID()}`,
  options: Parameters<typeof appWithIssuer>[2] & { claims?: Record<string, unknown> } = {},
): Promise<SignedIn> => {
  const { claims = {}, ...appOptions } = options
  const token = await issuer.sign({ ...claims, sub: subject })
  const app = appWithIssuer(db, issuer, appOptions)
  return {
    subject,
    call: async (path, init = {}) =>
      app.request(path, {
        method: init.method ?? 'GET',
        headers: {
          ...apiHeaders(token),
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...init.headers,
        },
        ...(init.body === undefined
          ? {}
          : { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) }),
      }),
    userId: async (owner) => {
      const { rows } = await owner.query<{ id: string }>(
        'select id from users where subject = $1',
        [subject],
      )
      return rows[0]!.id
    },
  }
}

export const deleteSubjects = async (owner: pg.Client, subjects: string[]): Promise<void> => {
  await owner.query('delete from users where subject = any($1::text[])', [subjects])
}
