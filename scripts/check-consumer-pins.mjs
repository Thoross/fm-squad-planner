#!/usr/bin/env node
/**
 * Both consumers must pin this package at the **same exact version**.
 *
 * This is the private-package equivalent of the vendored route's hash check,
 * and client ADR 0001 makes it a decision rather than a nicety: a package does
 * not remove drift, it relocates it from two copies of the code to two
 * versions of the dependency. The two halves deploy independently, so a
 * floating range lets the client apply one rule set while the API applies
 * another — silently. **Without this check the mechanism is weaker on drift
 * than the vendored copy it was chosen over.**
 *
 * Reads each consumer's `package.json`:
 *
 * - locally, from the sibling checkouts under `~/Documents/projects/`
 * - in CI, over the GitHub API with `CONSUMER_READ_TOKEN` — the same classic
 *   PAT the builds use to install this package, which carries `repo` read.
 *   `GITHUB_TOKEN` cannot do this: it is scoped to this repository alone.
 *
 * Usage:
 *   node scripts/check-consumer-pins.mjs            # siblings if present, else remote
 *   node scripts/check-consumer-pins.mjs --remote   # always over the API
 */
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE = '@thoross/fm-squad-planner-shared'
const OWNER = 'Thoross'
const CONSUMERS = ['fm-squad-planner-client', 'fm-squad-planner-server']

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const remoteOnly = process.argv.includes('--remote')
const token = process.env.CONSUMER_READ_TOKEN ?? ''

const notices = []
const failures = []

const own = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
console.log(`${PACKAGE}@${own.version} — checking consumer pins\n`)

/** `{ source, manifest }`, or `null` when the consumer has no manifest yet. */
async function loadManifest(repo) {
  if (!remoteOnly) {
    const local = join(dirname(root), repo, 'package.json')
    try {
      return { source: local, manifest: JSON.parse(await readFile(local, 'utf8')) }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      // A missing sibling is not an answer: fall through to the API.
    }
  }

  if (token === '') {
    notices.push(
      `${repo}: no local package.json and no CONSUMER_READ_TOKEN — not checked. ` +
        `Install the classic PAT as a repository secret so CI can read both consumers.`,
    )
    return null
  }

  const url = `https://api.github.com/repos/${OWNER}/${repo}/contents/package.json`
  const response = await fetch(url, {
    headers: {
      accept: 'application/vnd.github.raw+json',
      authorization: `Bearer ${token}`,
      'user-agent': `${PACKAGE}-pin-check`,
    },
  })

  if (response.status === 404) return null // no package.json in that repo yet
  if (!response.ok) {
    failures.push(`${repo}: GitHub API returned ${response.status} for package.json`)
    return null
  }
  return { source: url, manifest: JSON.parse(await response.text()) }
}

/** An exact pin: `0.1.0`. Not `^0.1.0`, not `~0.1.0`, not a tag or a URL. */
function isExact(range) {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(range)
}

const pins = new Map()

for (const repo of CONSUMERS) {
  const loaded = await loadManifest(repo)
  if (loaded === null) {
    if (!notices.some((notice) => notice.startsWith(`${repo}:`))) {
      notices.push(
        `${repo}: no package.json yet — nothing to pin. Wire the .npmrc, the exact pin ` +
          `and the link task when that repo is scaffolded.`,
      )
    }
    continue
  }

  const { manifest, source } = loaded
  const range =
    manifest.dependencies?.[PACKAGE] ??
    manifest.devDependencies?.[PACKAGE] ??
    manifest.peerDependencies?.[PACKAGE]

  if (range === undefined) {
    failures.push(
      `${repo}: has a package.json but does not depend on ${PACKAGE} (${source}). ` +
        `A consumer that has been scaffolded must pin the shared rules.`,
    )
    continue
  }

  if (!isExact(range)) {
    failures.push(
      `${repo}: pins ${PACKAGE} as "${range}" — must be an exact version, no range. ` +
        `Two deployments install at different times, so a range lets the two halves ` +
        `apply different rule sets.`,
    )
    continue
  }

  pins.set(repo, range)
  console.log(`  ok   ${repo} pins ${range}`)
}

const distinct = new Set(pins.values())
if (distinct.size > 1) {
  failures.push(
    `the consumers pin different versions: ${[...pins].map(([repo, v]) => `${repo}@${v}`).join(', ')}`,
  )
}

for (const notice of notices) console.log(`  note ${notice}`)

if (failures.length > 0) {
  console.error('\nFAIL')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}

console.log(
  distinct.size === 1
    ? `\nOK — both checked consumers pin ${[...distinct][0]}`
    : '\nOK — nothing contradicts, but not every consumer was checked (see notes above)',
)
