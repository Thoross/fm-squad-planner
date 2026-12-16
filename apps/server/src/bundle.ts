// The process's secret bundle (ADR 0024 §1, ADR 0028 §5): a JSON object of
// environment variable names to values, which Cloud Run mounts as a file. The
// deploy writes it, and nothing else does.
import { readFileSync } from 'node:fs'

export const BUNDLE_PATH = '/secrets/bundle.json'

// The environment with the bundle's values laid over it, so the deploy's env
// file can never clobber a secret. No file, as locally or before the infra
// mounts one, leaves the environment as it is. A file that is not an object of
// strings throws, so a bad bundle stops the boot instead of running half
// configured.
export function withBundle(env: NodeJS.ProcessEnv, path = BUNDLE_PATH): NodeJS.ProcessEnv {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return env
    throw error
  }
  const bundle: unknown = JSON.parse(text)
  if (
    typeof bundle !== 'object' ||
    bundle === null ||
    Array.isArray(bundle) ||
    !Object.values(bundle).every((value) => typeof value === 'string')
  ) {
    throw new Error(`${path} is not a JSON object of strings`)
  }
  return { ...env, ...(bundle as Record<string, string>) }
}
