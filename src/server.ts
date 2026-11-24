import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { assertSafeRole } from './db/assert-role.js'
import { createDb } from './db/client.js'
import { missingAppConfig, missingKindeConfig, readAppConfig } from './http/config.js'
import { invalidLimits } from './limits.js'
import type { Logger } from './logger/index.js'
import { errorMessage } from './utils/errorMessage.js'

// A refusal to boot. It has already been logged, so the entrypoint only exits.
export class BootError extends Error {
  override name = 'BootError'
}

export interface RunningServer {
  readonly port: number
  close(): Promise<void>
}

// Boots the API: checks its config and database role, then listens. src/index.ts
// calls this and exits non-zero on a BootError. Tests call it directly.
export async function startServer(env: NodeJS.ProcessEnv, log: Logger): Promise<RunningServer> {
  const url = env.DATABASE_URL
  if (!url) {
    log.error('DATABASE_URL is not set', { kind: 'config' })
    throw new BootError('DATABASE_URL is not set')
  }

  // ADR 0013 and ADR 0015 §5: the origin secret and the CORS allowlist. A missing
  // value does not stop the boot. The pipeline fails closed at request time, so
  // the warning here is the only signal of the misconfiguration.
  for (const name of missingAppConfig(env)) {
    log.warning(`${name} is not set; requests fail closed`, { kind: 'config' })
  }
  // ADR 0018 §3: without the Kinde credential a deletion still succeeds, and
  // the sweep deletes the identity within its day.
  for (const name of missingKindeConfig(env)) {
    log.warning(`${name} is not set; identity deletes are left to the sweep`, { kind: 'config' })
  }
  // ADR 0023 §10: an unreadable limit keeps its default, so it does not stop
  // the boot either.
  for (const name of invalidLimits(env)) {
    log.warning(`${name} is not a positive integer; using the default`, { kind: 'config' })
  }
  const config = readAppConfig(env)

  const db = createDb(url)

  // ADR 0016 §1: refuse to serve under a role that bypasses RLS.
  try {
    await assertSafeRole(db)
  } catch (error) {
    log.error('startup assertion failed', { kind: 'role' })
    console.error(errorMessage(error))
    await db.close()
    throw new BootError('startup assertion failed')
  }

  const app = createApp(db, config, log)

  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, port: readPort(env) }, (info: AddressInfo) => {
      log.info('server started', { port: info.port })
      resolve({
        port: info.port,
        close: async () => {
          server.close()
          await once(server, 'close')
          await db.close()
        },
      })
    })
  })
}

// Cloud Run tells the container which port to listen on through PORT.
export const readPort = (env: NodeJS.ProcessEnv): number => Number(env.PORT ?? 8080)
