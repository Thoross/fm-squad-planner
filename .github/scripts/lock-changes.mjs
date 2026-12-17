// Which workspaces a package-lock.json change reaches, for changes.sh. Prints
// one `<workspace>/package.json` line per workspace (a dependency change counts
// as a change to its package.json), or `all` when a change can't be
// pinned to one (the root's own dependencies, or no lockfile at the base).
//
// A changed entry is followed up through its dependents until it reaches a
// workspace, so a hoisted dependency counts for every workspace that uses it,
// directly or through another package. Dependents are matched by name, so two
// copies of one package count as one: that can only run more, never less.
//
// Usage: node lock-changes.mjs <base sha>   (compares it with the working tree)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ROOT = ''

// A lockfile key's node in the graph: a workspace path, the root, or a
// package name. A workspace's link entry stands for the workspace itself.
function nodeOf(key, entry) {
  if (entry?.link) return entry.resolved
  const at = key.lastIndexOf('node_modules/')
  return at === -1 ? key : key.slice(at + 'node_modules/'.length)
}

// The node a changed entry counts against. A nested copy is used only by the
// package (or workspace) it sits under, so it counts against that one.
function changedNode(key, entry) {
  const at = key.lastIndexOf('/node_modules/')
  return at === -1 ? nodeOf(key, entry) : nodeOf(key.slice(0, at), null)
}

export function affected(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  const workspaces = new Set(
    [...keys].filter((key) => key !== ROOT && !key.includes('node_modules/')),
  )

  const dependents = new Map()
  for (const lock of [before, after]) {
    for (const [key, entry] of Object.entries(lock)) {
      const node = nodeOf(key, entry)
      for (const field of [
        'dependencies',
        'devDependencies',
        'optionalDependencies',
        'peerDependencies',
      ]) {
        for (const name of Object.keys(entry[field] ?? {})) {
          if (!dependents.has(name)) dependents.set(name, new Set())
          dependents.get(name).add(node)
        }
      }
    }
  }

  const queue = [...keys]
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => changedNode(key, after[key] ?? before[key]))
  if (queue.length === 0) return new Set()
  const seen = new Set()
  const reached = new Set()
  while (queue.length > 0) {
    const node = queue.pop()
    if (seen.has(node)) continue
    seen.add(node)
    if (node === ROOT) return 'all'
    if (workspaces.has(node)) {
      // Stop here: changes.sh already runs a workspace's consumers.
      reached.add(node)
      continue
    }
    queue.push(...(dependents.get(node) ?? []))
  }
  // A change nothing depends on, such as a removed package: run everything.
  return reached.size === 0 ? 'all' : reached
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2]
  let before
  try {
    before = JSON.parse(
      execFileSync('git', ['show', `${base}:package-lock.json`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 1 << 28,
      }),
    ).packages
  } catch {}
  // No lockfile, or one from before npm 7 with no `packages`, at the base.
  if (!before) {
    console.log('all')
    process.exit(0)
  }
  const after = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages
  const result = affected(before, after)
  console.log(
    result === 'all'
      ? 'all'
      : [...result].map((workspace) => `${workspace}/package.json`).join('\n'),
  )
}
