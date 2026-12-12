// `npm run mirror:plan -- <listing> [<index>]`: plans the publish of
// mirror/project/ to the design system artifact named in
// design-sync/target.json. It never publishes; Claude Code's Artifact tool
// does, call by call, from the plan.
//
// <listing> is the artifact's file listing saved to a file: the output of the
// Artifact tool's list action with scope "files", pasted as is (lines like
// `- "project/README.md"  text/markdown  7902 bytes  sha256 d3ac9d25…`), or
// one path per line. With the sha256 prefixes, files whose bytes already match
// are left out.
//
// <index> is the artifact's project/design-system.json, read and saved to a
// file. Every build stamps lastChange.at afresh, so the index's hash never
// matches; the plan compares the two indexes without lastChange.at instead.
// Then a sync whose only change is the commit (lastChange.via) or the note
// still sends the index. Without <index>, the index goes only with content.
//
// Output: mirror/publish.json, the calls in order:
//
//   - content calls: every changed or new file under project/, and a null for
//     each file the artifact still has that the mirror no longer writes
//     (a component removed or renamed). At most 250 paths and 14 MiB a call.
//   - the index call, last: project/design-system.json on its own, so the
//     artifact never names a state that is only half sent. It goes whenever
//     a content call does, or the index itself changed.
//
// Never removed: project/archived/ (kept from the hand-made system), the
// files the page generates (api/, manifest.json) and anything outside
// project/ (the type's own files).
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [listing, remoteIndexFile] = process.argv.slice(2)
if (!listing) {
  throw new Error(
    'usage: npm run mirror:plan -- <file holding the artifact listing> [<its design-system.json>]',
  )
}

const root = new URL('../', import.meta.url)
const mirror = fileURLToPath(new URL('mirror/', root))
const at = (path: string) => `${mirror}${path}`
const { url } = JSON.parse(readFileSync(new URL('design-sync/target.json', root), 'utf8'))
const INDEX = 'project/design-system.json'

// ── The mirror's files ─────────────────────────────────────────────────────
const walk = (dir: string): string[] =>
  readdirSync(at(dir), { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.')) // the artifact takes no dot-files (.DS_Store)
    .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))
let local: string[]
try {
  local = walk('project').sort()
} catch {
  throw new Error('mirror/project is missing: run npm run mirror')
}
if (!local.includes(INDEX)) throw new Error(`${INDEX} is missing: run npm run mirror`)

// ── The artifact's files ───────────────────────────────────────────────────
const remote = new Map<string, string | undefined>()
for (const line of readFileSync(listing, 'utf8').split('\n')) {
  const quoted = /^\s*-\s*"([^"]+)"/.exec(line)
  const path = quoted ? quoted[1] : line.trim()
  if (!path || /\s/.test(path)) continue
  remote.set(path, /sha256 ([0-9a-f]{8,64})/.exec(line)?.[1])
}
if (!remote.has(INDEX)) {
  throw new Error(
    `the listing has no ${INDEX}: is it the listing of ${url}? A system with no index ` +
      'is set up by hand once, as the type SKILL.md says',
  )
}

const sha256 = (path: string) =>
  createHash('sha256')
    .update(readFileSync(at(path)))
    .digest('hex')
const changed = local.filter((path) => {
  if (path === INDEX) return false
  const prefix = remote.get(path)
  return prefix === undefined || !sha256(path).startsWith(prefix)
})
const added = changed.filter((path) => !remote.has(path))

// The index, compared without lastChange.at (a fresh timestamp every build).
type Index = { lastChange?: Record<string, unknown> } & Record<string, unknown>
const withoutAt = (index: Index) => {
  const { at: _at, ...lastChange } = index.lastChange ?? {}
  return JSON.stringify({ ...index, lastChange })
}
const readIndex = (file: string): Index => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} is not the artifact's ${INDEX}: ${(error as Error).message}`)
  }
}
const remoteIndexPrefix = remote.get(INDEX)
const indexChanged =
  remoteIndexFile === undefined
    ? undefined
    : !(remoteIndexPrefix && sha256(INDEX).startsWith(remoteIndexPrefix)) &&
      withoutAt(readIndex(remoteIndexFile)) !== withoutAt(readIndex(at(INDEX)))
const kept = (path: string) =>
  !path.startsWith('project/') ||
  path.startsWith('project/archived/') ||
  path.startsWith('project/api/') ||
  path === 'project/manifest.json'
const removed = [...remote.keys()].filter((path) => !kept(path) && !local.includes(path)).sort()

// ── The calls ──────────────────────────────────────────────────────────────
type Call = { file_path: string; files: Record<string, string | null> }
const MAX_PATHS = 250
const MAX_BYTES = 14 * 1024 * 1024
const calls: Call[] = []
let paths: string[] = []
let bytes = 0
const flush = (removals: string[] = []) => {
  if (!paths.length) return
  const [first, ...rest] = paths
  calls.push({
    file_path: at(first),
    files: Object.fromEntries([
      ...rest.map((p) => [p, p]),
      ...removals.map((p) => [p, null] as const),
    ]),
  })
  paths = []
  bytes = 0
}
for (const path of changed) {
  const size = statSync(at(path)).size
  if (paths.length && (paths.length >= MAX_PATHS || bytes + size > MAX_BYTES)) flush()
  paths.push(path)
  bytes += size
}
// Removals ride in the last content call. With nothing to send but removals,
// tokens.css carries them: the mirror writes it every build.
if (removed.length && !paths.length) paths.push('project/tokens.css')
flush(removed)
if (calls.length || indexChanged) calls.push({ file_path: at(INDEX), files: {} })
const upToDate = calls.length === 0

// null: not compared (no <index> given).
const plan = {
  url,
  root: mirror,
  upToDate,
  changed,
  added,
  removed,
  indexChanged: indexChanged ?? null,
  calls,
}
writeFileSync(at('publish.json'), `${JSON.stringify(plan, null, 2)}\n`)

console.log(
  upToDate
    ? `mirror/publish.json: ${url} already matches mirror/project; nothing to publish`
    : calls.length === 1
      ? `mirror/publish.json: only ${INDEX} changed (such as lastChange.via); 1 call`
      : `mirror/publish.json: ${changed.length} files to send (${added.length} new), ` +
        `${removed.length} to remove, in ${calls.length} calls (the last is the index)`,
)
for (const path of removed) console.log(`  remove ${path}`)
if (indexChanged === undefined) {
  console.log(
    `  ${INDEX} not compared: pass the artifact's copy as a second argument to catch a ` +
      'change to lastChange alone',
  )
}
