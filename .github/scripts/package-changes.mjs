// What changed in a package.json between a base commit and the checkout, one
// key a line: a top-level field, or `<field>.<key>` for an entry of an object
// field such as `scripts.check` or `dependencies.zod`. changes.sh reads it to
// let script-only edits of the root package.json run nothing, and to run
// shared only when a consumer's pin on it moves.
//
// Usage: package-changes.mjs <base sha> <path to package.json>
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export function changedKeys(before, after) {
  const changed = []
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [a, b] = [before[field], after[field]]
    if (isObject(a) || isObject(b)) {
      const [x, y] = [isObject(a) ? a : {}, isObject(b) ? b : {}]
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (JSON.stringify(x[key]) !== JSON.stringify(y[key])) changed.push(`${field}.${key}`)
      }
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      changed.push(field)
    }
  }
  return changed
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, path] = process.argv.slice(2)
  const read = (text) => (text === undefined ? {} : JSON.parse(text))
  let before
  try {
    before = execFileSync('git', ['show', `${base}:${path}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {}
  let after
  try {
    after = readFileSync(path, 'utf8')
  } catch {}
  // A file added or deleted since the base counts every key as changed.
  const keys = changedKeys(read(before), read(after))
  if (keys.length) console.log(keys.join('\n'))
}
