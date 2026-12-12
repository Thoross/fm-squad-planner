import type { Hono } from 'hono'
import { createApp } from '@/app.ts'
import type { AppConfig } from '@/http/config.ts'
import type { Db } from '@/db/client.ts'
import type { AuthedEnv } from '@/http/env.ts'
import type { Logger } from '@/logger/index.ts'
import { createLogger } from '@/logger/index.ts'
import { defaultConfig } from './defaultConfig.ts'
import { testConfig, type TestIssuer } from './testIssuer.ts'

// The full app as an environment runs it, with its auth config pointed at a
// local test issuer, and the headers a real call through the Worker carries.

export const appWithIssuer = (
  db: Db,
  issuer: TestIssuer,
  options: {
    log?: Logger
    now?: () => Date
    mount?: (api: Hono<AuthedEnv>) => void
    config?: Partial<AppConfig>
  } = {},
) =>
  createApp(
    db,
    { ...defaultConfig, auth: testConfig(issuer), ...options.config },
    options.log ?? createLogger(() => {}),
    options.mount,
    options.now,
  )

export const apiHeaders = (token?: string): Record<string, string> => ({
  'X-Origin-Auth': defaultConfig.originSecrets.current,
  'FMSP-Wire': '3',
  ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
})
