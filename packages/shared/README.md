# FM Squad Planner Shared

`@thoross/fm-squad-planner-shared` defines the data types, validation rules,
Football Manager role catalogue, and import format used by FM Squad Planner.
It lets the [client](https://github.com/Thoross/fm-squad-planner-client)
validate local saves in the browser and the
[server](https://github.com/Thoross/fm-squad-planner-server) apply the same
rules to API writes. The compiled TypeScript package is private and published
to GitHub Packages.

## Why this exists

The [shared validation ADR](https://github.com/Thoross/fm-squad-planner-client/blob/main/docs/adr/0001-shared-seam.md)
defines where each group of rules runs.

| Group | Test                    | Where it lives                |
| ----- | ----------------------- | ----------------------------- |
| **A** | one record is enough    | here                          |
| **B** | one save is enough      | here                          |
| **C** | the server is necessary | the API's authorisation layer |

Three layers, each with one job: **this package reports** (it decides whether
data is acceptable and produces the user-facing rejection list), **the API
authorises** Group C and re-validates every write with this package, and **the
DDL guarantees integrity** as the backstop.

## Install

```sh
npm install --save-exact "@thoross/fm-squad-planner-shared@VERSION"
```

Replace `VERSION` with the release you need. In this repo the client, server
and design system use the workspace, pinned to its exact version so they apply
the same rules even when they deploy at different times.
`npm run check:consumer-pins`, which CI runs, checks for drift.

The scope resolves through a committed `.npmrc` in each consumer:

```
@thoross:registry=https://npm.pkg.github.com
```

Locally, a classic PAT with `read:packages` in `~/.npmrc`. The two builds are
not symmetric: the client builds in GitHub Actions, where this package grants
the client repo **Read** and the workflow installs with its own `GITHUB_TOKEN`,
so no PAT is involved (client ADR 0011); the API takes a PAT at Docker build
time as a **BuildKit secret mount** — never an `.npmrc` copied into an image
layer, which would ship the credential to anyone who can pull the image.

## Use

```ts
import { validateRecord, validateSave, formatRejections } from '@thoross/fm-squad-planner-shared'
import { positionGroupOf, inPossessionRolesOf } from '@thoross/fm-squad-planner-shared/catalogue'

// Group A: one record is enough.
const result = validateRecord('player', row)
if (!result.ok) console.log(formatRejections(result.rejections))

// Group A then Group B, across a whole save.
const save = validateSave(bundle)

// The catalogue: a role's identity is (position group, name), never the name.
inPossessionRolesOf(positionGroupOf('DCR')!) // → Centre-Back's roles
```

### The storage interface's shared half

The wire types the two `SaveStore` implementations and the API compile against
(client ADR 0002, amended by 0003 and 0004; server ADRs 0006 and 0009), and the
one rule both must apply identically:

```ts
import {
  validateBatch,
  checkBatchVersions,
  bundleLookup,
  validateSaveAfterBatch,
  WIRE_VERSION,
  WIRE_HEADER,
} from '@thoross/fm-squad-planner-shared'

// Group A for a batch: rows, create-without-version / update-with-version,
// each row once, a player's position set, the snapshot's shape.
const parsed = validateBatch(body)

// Server ADR 0006's table: stale / gone / apply, against the rows before the batch.
const check = checkBatchVersions(batch, bundleLookup(storedSave))

// Group B against the save as the batch leaves it, snapshot ids included.
const rejections = validateSaveAfterBatch(batch, after)

fetch(url, { headers: { [WIRE_HEADER]: String(WIRE_VERSION) } })
```

Also: `LoadedSave`, `SaveSummary`, `Batch`, `BatchResult`, `DeleteSaveResult`,
`Snapshot`, `StorageError` with its four kinds, the `SaveStore` interface, and
Zod schemas for every wire body. `WIRE_VERSION` is bumped **only** when a
request or response shape changes — never for a validator or catalogue change.

### Nations

```ts
import { NATIONS, isNationCode, nationOf } from '@thoross/fm-squad-planner-shared/catalogue'

isNationCode('GB-ENG') // true — FM's home nations are ISO 3166-2
isNationCode('GB') // false — FM has no UK nation
nationOf('DE') // { code: 'DE', name: 'Germany', short: 'GER', aliases: [] }
```

`nations.json` (client ADR 0013) is frozen: ISO 3166-1 plus `XK` and the four
home nations, minus `GB`. `short` is FIFA's trigramme and is display-only. The
server seeds `countries (code, name)` from this file. A player's
`nationality` must be one of these codes (rule `nation_unknown`).
`scripts/generate-nations.mjs` records how it was made; re-running it is a
decision, not a build step.

### The canonical import format

Server ADR 0008. The client runs the whole pipeline; this subpath is what the
pipeline and any later adapter share.

```ts
import {
  fromCsv,
  fromJson,
  validateCanonicalRows,
  normaliseName,
  renderFormatDocument,
} from '@thoross/fm-squad-planner-shared/import-format'

const decoded = fromCsv(text) // or fromJson — one schema, two decoders
if (!decoded.ok) show(decoded.errors) // the file itself is unreadable
const { accepted, rejected } = validateCanonicalRows(decoded.rows) // partial success
normaliseName('José  Gómez') // 'jose gomez' — the matching key
```

An optional field a row does not supply is **absent** on the validated row,
whether it arrived as an empty cell, `null` or a blank string. Matching, the
merge and the batch are the client's. `docs/import-format.md` is the generated
format document, and a test fails when it drifts from
`renderFormatDocument()`. Regenerate it with
`UPDATE_FORMAT_DOC=1 npx vitest run test/import-format.test.ts`.

Subpaths: `.`, `./catalogue`, `./import-format`.

## Local iteration

Both consumers have `mise run link` / `mise run unlink`. While linked, run the
watcher here, because the package ships **compiled** output:

```sh
npm run watch
```

CI and deployment builds install published packages. Run `mise run unlink`
in the consumer before checking a deploy so it uses the pinned release.

## Commands

| Command                       | What it does                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------- |
| `npm run build`               | Bundle ESM with Vite, emit TypeScript declarations, and ship the catalogue JSON |
| `npm run watch`               | Rebuild the package with Vite when source files change, for use while linked    |
| `npm run check`               | Typecheck everything, including tests                                           |
| `npm test`                    | Vitest, including the DDL drift test                                            |
| `npm run lint` / `format`     | Prettier                                                                        |
| `npm run check:consumer-pins` | Both consumers pin the same exact version                                       |

## Releasing

Bump the minor version and every consumer's pin in one commit, merge, then
push the tag `shared/v<version>`.
`.github/workflows/publish-shared.yml` at the repo root runs the tests, builds,
checks the tag against `package.json`, and publishes with Actions' own `GITHUB_TOKEN` — which carries
`write:packages` inside the workflow, so no personal credential needs a new
scope.

## Toolchain

Node is pinned in `mise.toml`. With [mise](https://mise.jdx.dev):

```sh
mise install && npm ci   # at the repo root
```
