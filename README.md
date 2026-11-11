# @thoross/fm-squad-planner-shared

The rules both halves of **FM Squad Planner** apply: the closed vocabularies,
the entity types, the FM role catalogue, and the Group A and Group B
validators.

Consumed by [`fm-squad-planner-client`](https://github.com/Thoross/fm-squad-planner-client)
and [`fm-squad-planner-server`](https://github.com/Thoross/fm-squad-planner-server).
Private, published to GitHub Packages.

## Why this exists

The design note says validation lives in one place _and_ that local mode works
with no account and no network. Client ADR 0001 resolves that as **one home per
rule**:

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
npm install @thoross/fm-squad-planner-shared@0.2.0
```

Both consumers **pin exactly, no `^`** — two deployments install at different
times, and a range lets the two halves apply different rule sets. A CI job here
checks that both pin the same version.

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
import { validateRecord, validateSave, formatRejections } from '@thoross/fm-squad-planner-shared';
import { positionGroupOf, inPossessionRolesOf } from '@thoross/fm-squad-planner-shared/catalogue';

// Group A: one record is enough.
const result = validateRecord('player', row);
if (!result.ok) console.log(formatRejections(result.rejections));

// Group A then Group B, across a whole save.
const save = validateSave(bundle);

// The catalogue: a role's identity is (position group, name), never the name.
inPossessionRolesOf(positionGroupOf('DCR')!); // → Centre-Back's roles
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
	WIRE_HEADER
} from '@thoross/fm-squad-planner-shared';

// Group A for a batch: rows, create-without-version / update-with-version,
// each row once, a player's position set, the snapshot's shape.
const parsed = validateBatch(body);

// Server ADR 0006's table: stale / gone / apply, against the rows before the batch.
const check = checkBatchVersions(batch, bundleLookup(storedSave));

// Group B against the save as the batch leaves it, snapshot ids included.
const rejections = validateSaveAfterBatch(batch, after);

fetch(url, { headers: { [WIRE_HEADER]: String(WIRE_VERSION) } });
```

Also: `LoadedSave`, `SaveSummary`, `Batch`, `BatchResult`, `DeleteSaveResult`,
`Snapshot`, `StorageError` with its four kinds, the `SaveStore` interface, and
Zod schemas for every wire body. `WIRE_VERSION` is bumped **only** when a
request or response shape changes — never for a validator or catalogue change.

Subpaths: `.`, `./catalogue`, `./import-format` (empty until server ticket 10
decides the canonical import format).

## Local iteration

Both consumers have `mise run link` / `mise run unlink`. While linked, run the
watcher here, because the package ships **compiled** output:

```sh
npm run watch
```

A link is local state and is never committed, so CI, Vercel and the container
build always install the published artifact. The residual risk is that a link
is invisible: **`mise run unlink` before testing a deploy** has to become
habit.

## Commands

| Command                       | What it does                                        |
| ----------------------------- | --------------------------------------------------- |
| `npm run build`               | `tsc` to compiled ESM + `.d.ts`, then ship the JSON |
| `npm run watch`               | `tsc --watch`, for use while linked                 |
| `npm run check`               | Typecheck everything, including tests               |
| `npm test`                    | Vitest, including the DDL drift test                |
| `npm run lint` / `format`     | Prettier                                            |
| `npm run check:consumer-pins` | Both consumers pin the same exact version           |

## Releasing

Bump the minor version, commit, then tag:

```sh
npm version minor && git push --follow-tags
```

`.github/workflows/publish.yml` runs the tests, builds, checks the tag against
`package.json`, and publishes with Actions' own `GITHUB_TOKEN` — which carries
`write:packages` inside the workflow, so no personal credential needs a new
scope.

## Toolchain

Node is pinned in `mise.toml`. With [mise](https://mise.jdx.dev):

```sh
mise install && npm install && mise run setup
```
