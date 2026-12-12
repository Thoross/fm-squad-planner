// Where each nation's flag is served from (ADR 0013 §5). The flags are
// `flag-icons` SVGs, each emitted as its own file and never inlined, so this
// map holds only their URLs: no table maps a code to a file name, which is the
// lower-cased code. A flag is fetched when an image asks for it, and no sooner.
import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'

/**
 * The `flag-icons` folder the flags come from, in the monorepo root's
 * node_modules. Relative to this file, so it holds for every Vite project that
 * compiles it. `import.meta.glob` needs it spelt out again.
 */
export const FLAG_DIR = '../../../../../node_modules/flag-icons/flags/4x3/'

const FLAGS = import.meta.glob<string>('../../../../../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})

/** The URL of a nation's flag (`gb-eng.svg`), or `undefined` for a code `flag-icons` lacks. */
export function flagUrl(code: NationCode): string | undefined {
  return FLAGS[`${FLAG_DIR}${code.toLowerCase()}.svg`]
}
