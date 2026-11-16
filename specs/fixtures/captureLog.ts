import { createLogger } from '@/logger/index.ts'

// A real logger whose lines are kept, parsed, for a test to assert on.
export function captureLog(now?: () => Date) {
  const lines: Record<string, unknown>[] = []
  const log = createLogger((line) => lines.push(JSON.parse(line) as Record<string, unknown>), now)
  return { log, lines }
}
