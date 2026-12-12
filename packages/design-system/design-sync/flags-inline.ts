// The mirror's stand-in for src/lib/nations/flags.ts. The app emits each flag
// as its own file. A mirror is one script, and the design system page blocks
// images from other hosts, so its flags are compiled into the bundle as
// data: URIs (about 2.6 MB before gzip).
import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'

const FLAGS = import.meta.glob<string>('../../../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
})

export const FLAG_DIR = '../../../node_modules/flag-icons/flags/4x3/'

export function flagUrl(code: NationCode): string | undefined {
  const svg = FLAGS[`${FLAG_DIR}${code.toLowerCase()}.svg`]
  return svg === undefined ? undefined : `data:image/svg+xml,${encodeURIComponent(svg)}`
}
