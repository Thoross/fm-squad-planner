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
npm install @thoross/fm-squad-planner-shared@0.1.0
```

Both consumers **pin exactly, no `^`** — two deployments install at different
times, and a range lets the two halves apply different rule sets. A CI job here
checks that both pin the same version.

The scope resolves through a committed `.npmrc` in each consumer:

```
@thoross:registry=https://npm.pkg.github.com
```

and a classic PAT with `read:packages` in each build. The two are not
symmetric: the client takes it as a Vercel environment variable, while the API
takes it at Docker build time as a **BuildKit secret mount** — never an
`.npmrc` copied into an image layer, which would ship the credential to anyone
who can pull the image.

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
