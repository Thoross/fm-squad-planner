import type { MiddlewareHandler } from 'hono'

// Structured JSON logger. ADR 0018 §7 and the scaffold ticket limit what a log
// line may carry: the users.id UUID and error kinds. Never a Kinde subject, an
// email address, or a request or response body. Fields are allowlisted here so
// a caller cannot add one by accident. Cloud Logging reads `severity` and ADR
// 0026's log-match alerts read `page`.

export type Severity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR'

export type LogFields = {
  user_id?: string
  kind?: string
  method?: string
  // Path without the query string, so query parameters never reach a log.
  path?: string
  status?: number
  duration_ms?: number
  port?: number
  // Which Neon quota suspended the compute (ADR 0025 §4).
  cause?: string
  // A global rate limit's reason, its day's total and its figure (ADR 0023 §2).
  limit?: string
  total?: number
  max?: number
  // Shares of the Neon period's CU-hours and transfer used (ADR 0025 §5).
  compute_share?: number
  transfer_share?: number
  page?: string
}

const ALLOWED_FIELDS = [
  'user_id',
  'kind',
  'method',
  'path',
  'status',
  'duration_ms',
  'port',
  'cause',
  'limit',
  'total',
  'max',
  'compute_share',
  'transfer_share',
  'page',
] as const satisfies readonly (keyof LogFields)[]

export type LogWriter = (line: string) => void

export interface Logger {
  debug(message: string, fields?: LogFields): void
  info(message: string, fields?: LogFields): void
  warning(message: string, fields?: LogFields): void
  error(message: string, fields?: LogFields): void
}

const writeToStdout: LogWriter = (line) => {
  process.stdout.write(`${line}\n`)
}

export function createLogger(
  write: LogWriter = writeToStdout,
  now: () => Date = () => new Date(),
): Logger {
  const emit = (severity: Severity, message: string, fields: LogFields = {}) => {
    const entry: Record<string, string | number> = {
      time: now().toISOString(),
      severity,
      message,
    }
    for (const key of ALLOWED_FIELDS) {
      const value: unknown = fields[key]
      // Only primitives pass, so an object cannot smuggle a payload through.
      if (typeof value === 'string' || typeof value === 'number') {
        entry[key] = value
      }
    }
    write(JSON.stringify(entry))
  }

  return {
    debug: (message, fields) => emit('DEBUG', message, fields),
    info: (message, fields) => emit('INFO', message, fields),
    warning: (message, fields) => emit('WARNING', message, fields),
    error: (message, fields) => emit('ERROR', message, fields),
  }
}

export const logger = createLogger()

// Logs one line per request after the response is produced. The body is never
// read, so it cannot appear in a log.
export function requestLogger(log: Logger = logger): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now()
    await next()
    log.info('request', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      duration_ms: Math.round(performance.now() - started),
    })
  }
}
