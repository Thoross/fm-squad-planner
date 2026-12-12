// Which flags the page has fetched, read from the browser's resource timings.
import { FLAG_DIR } from '#lib/nations/flags.ts'

const FLAG = new RegExp(`${FLAG_DIR}([\\w-]+)\\.svg`)

/** The lower-cased code of the flag at this URL, if it is one. */
export function flagIn(url: string): string | undefined {
  return FLAG.exec(url)?.[1]
}

/** Forget the flags fetched so far. */
export function forgetFetchedFlags(): void {
  // The default buffer of 250 entries fills with the test runner's own modules.
  performance.setResourceTimingBufferSize(10_000)
  performance.clearResourceTimings()
}

/** The lower-cased codes of the flags fetched since the last `forgetFetchedFlags`. */
export function fetchedFlags(): string[] {
  return performance
    .getEntriesByType('resource')
    .map((entry) => flagIn(entry.name))
    .filter((code) => code !== undefined)
}
