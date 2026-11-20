// The mirror's stand-in for src/lib/nations/flags.ts. The app emits each flag
// as its own file; a mirror is one script, so its flags load from the pinned
// flag-icons release on jsDelivr instead of 2.6 MB of inlined SVG.
import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
import pkg from 'flag-icons/package.json' with { type: 'json' }

export const FLAG_DIR = `https://cdn.jsdelivr.net/npm/flag-icons@${pkg.version}/flags/4x3/`

export function flagUrl(code: NationCode): string | undefined {
  return `${FLAG_DIR}${code.toLowerCase()}.svg`
}
