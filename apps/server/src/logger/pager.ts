import type { LogFields, Logger } from './index.js'

// ADR 0026 §5. A line meant to alert carries `page: "<signal>"`, and one
// log-match policy fires on any line that has it. That policy is capped at 20
// alerts a day across every signal, so `page` marks a transition, not a repeat:
// each signal pages at most once per instance per UTC day. Every other line of
// the signal is still logged, without `page`.
//
// One pager per instance, as ADR 0026 §5 sets the limit per instance. Its
// memory is the instance's, so a second instance pages again the same day.

export type PageSeverity = 'warning' | 'error'

export interface Pager {
  // Logs the line, with `page: signal` if this is the signal's first line of
  // the UTC day on this instance. The caller cannot set `page` itself.
  log(
    severity: PageSeverity,
    signal: string,
    message: string,
    fields?: Omit<LogFields, 'page'>,
  ): void
}

// The UTC calendar day, as YYYY-MM-DD.
const utcDay = (date: Date): string => date.toISOString().slice(0, 10)

export function createPager(log: Logger, now: () => Date): Pager {
  const lastPaged = new Map<string, string>()

  return {
    log(severity, signal, message, fields = {}) {
      const today = utcDay(now())
      // Spread first, so a `page` smuggled in through a cast never survives.
      const line: LogFields = { ...fields, page: undefined }
      if (lastPaged.get(signal) !== today) {
        lastPaged.set(signal, today)
        line.page = signal
      }
      log[severity](message, line)
    },
  }
}
