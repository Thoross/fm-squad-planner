// The mirror bundle's entry. Built as one classic script that assigns
// `window.FMSP`, with Svelte and every dependency compiled in, so a page in
// Claude Design runs the real shadcn-svelte components with nothing else
// loaded. See design-sync/runtime/mount.ts for how a page places them.

import * as lib from '#lib/index.ts'
import { mount, mountWithin, names, register, start } from './runtime/mount.ts'

// Every PascalCase export is a component; the rest (cn, *Variants) are helpers.
const components = Object.fromEntries(
  Object.entries(lib).filter(([name, value]) => /^[A-Z]/.test(name) && typeof value === 'function'),
)
register(components)
start()

export { components, mount, mountWithin, names }
export const version = __FMSP_VERSION__
