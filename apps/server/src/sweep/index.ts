// The daily sweep (ADR 0016 §3, ADR 0018 §4, ADR 0025 §5, ADR 0024 §5). It
// keeps the local accounts and Kinde in step within a day, clears the
// deletion outbox, and logs Neon's usage. src/sweep.ts runs it and exits
// non-zero when it answers false, so Cloud Run counts the run as failed.
//
// It connects as sweeper and calls only sweeper's definer functions. Like the
// API, it never logs a subject (ADR 0018 §7).

import { ACCESS_TOKEN_LIFETIME_S, CLOCK_TOLERANCE_S } from '../auth/verifier.js'
import { roleViolations } from '../db/assert-role.js'
import { createDb, type Db } from '../db/client.js'
import { readKinde } from '../http/config.js'
import { createKindeManagement } from '../kinde/management.js'
import type { Logger } from '../logger/index.js'
import { createPager } from '../logger/pager.js'
import { errorMessage } from '../utils/errorMessage.js'
import { readNeonConfig, readNeonUsage } from './neon-usage.js'

// An outbox row is purged this long after Kinde confirmed the delete: the
// access-token lifetime, plus the verifier's tolerance on exp, plus as much
// again for Kinde's clock and Postgres's to disagree. 17 minutes.
export const OUTBOX_PURGE_AFTER_S = ACCESS_TOKEN_LIFETIME_S + 2 * CLOCK_TOLERANCE_S

const NEON_USAGE_HIGH = 0.8

const selectSubjects = async (db: Db, sql: string): Promise<string[]> =>
  db.withAnonymous(async (tx) => (await tx.query<{ s: string }>(sql)).rows.map((row) => row.s))

const runAsSweeper = (db: Db, sql: string, params: unknown[]) =>
  db.withAnonymous((tx) => tx.query(sql, params))

// Answers whether the run did all of its work. Unlike the API, a missing Kinde
// or Neon config fails the run: the sweep exists for those steps, and a run
// that skips them must not look like a healthy one (ADR 0026 §6).
export async function runSweep(
  env: NodeJS.ProcessEnv,
  log: Logger,
  now: () => Date = () => new Date(),
): Promise<boolean> {
  const url = env.DATABASE_URL
  if (!url) {
    log.error('DATABASE_URL is not set', { kind: 'config' })
    return false
  }

  // The sweep holds its own Kinde credential (ADR 0016 §3). The deploy's env
  // file is the API's too, so its client ID has a name of its own; the
  // secret comes from the sweep's bundle.
  const kindeConfig = readKinde({ ...env, KINDE_CLIENT_ID: env.SWEEP_KINDE_CLIENT_ID })
  const neonConfig = readNeonConfig(env)
  let ok = true

  const db = createDb(url)
  try {
    // ADR 0016 §1, as the API checks it before serving.
    const violations = await roleViolations(db)
    if (violations.length > 0) {
      log.error('startup assertion failed', { kind: 'role' })
      console.error(violations.join('; '))
      return false
    }

    await runAsSweeper(db, 'select purge_identity_deletions(make_interval(secs => $1))', [
      OUTBOX_PURGE_AFTER_S,
    ])

    if (kindeConfig === undefined) {
      log.error('the Kinde credential is not set; skipping the Kinde steps', { kind: 'config' })
      ok = false
    } else {
      // Local subjects are read before Kinde's: a user who signs up in
      // between is in Kinde's list and not in ours, so is never mistaken for
      // one Kinde no longer has.
      const local = await selectSubjects(db, 'select list_subjects() as s')
      const unconfirmed = await selectSubjects(
        db,
        'select list_unconfirmed_identity_deletions() as s',
      )
      // The client mints its token on this first call, not before.
      const kinde = createKindeManagement(kindeConfig, now)
      const held = await kinde.listUserIds()
      if (held === undefined || (local.length > 0 && !local.some((subject) => held.has(subject)))) {
        // Without the whole list, no subject can be judged gone. A list that
        // holds none of the local users is a wrong environment or a broken
        // answer, not every user deleting themselves: it would wipe every
        // account.
        log.error('kinde users unreadable', { kind: 'kinde' })
        ok = false
      } else {
        // The listing can miss a user who moves between pages while it is
        // walked, so each absence is checked on its own before it counts.
        const stillHeld = async (subject: string) =>
          held.has(subject) || (await kinde.userExists(subject))
        let failed = 0
        for (const subject of unconfirmed) {
          // A subject Kinde no longer holds needs no delete, only the record.
          if ((await stillHeld(subject)) === false || (await kinde.deleteUser(subject))) {
            await runAsSweeper(db, 'select confirm_identity_deletion($1)', [subject])
          } else {
            failed += 1
          }
        }
        // The next run retries these, so they do not fail this one.
        if (failed > 0) {
          log.warning('identity delete retry failed', { kind: 'kinde', total: failed })
        }
        let unchecked = 0
        for (const subject of local) {
          const exists = await stillHeld(subject)
          if (exists === false) {
            await runAsSweeper(db, 'select delete_user_by_subject($1)', [subject])
          } else if (exists === undefined) {
            unchecked += 1
          }
        }
        if (unchecked > 0) {
          log.warning('kinde user check failed', { kind: 'kinde', total: unchecked })
        }
      }
    }
  } catch (error) {
    log.error('sweep failed', { kind: 'database' })
    console.error(errorMessage(error))
    ok = false
  } finally {
    await db.close()
  }

  // Last, and whatever the database did: a suspended compute is when the
  // usage figures matter most, and this call does not need it awake.
  if (neonConfig === undefined) {
    log.error('the Neon key or project is not set; skipping neon_usage', { kind: 'config' })
    ok = false
  } else {
    const usage = await readNeonUsage(neonConfig)
    if (usage === undefined) {
      log.error('neon usage unreadable', { kind: 'neon' })
      ok = false
    } else {
      const fields = { compute_share: usage.computeShare, transfer_share: usage.transferShare }
      if (Math.max(usage.computeShare, usage.transferShare) >= NEON_USAGE_HIGH) {
        createPager(log, now).log('warning', 'neon_usage_high', 'neon_usage', fields)
      } else {
        log.info('neon_usage', fields)
      }
    }
  }
  return ok
}
