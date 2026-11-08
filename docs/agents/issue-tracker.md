# Issue tracker: this repo has none

**This repo holds no issues, no specs and no wayfinder map.** It records no
decisions: it is an artifact that two wayfinder efforts write to, which is why
client ticket 02 gave it its own repository but deliberately _not_ its own
effort or vault issues folder.

Do not create `.scratch/`, and do not create a `Shared Issues/` folder in the
vault.

## Where the decisions about this package live

Both efforts' issues are local markdown in the shared Obsidian vault at
`$FM_VAULT` (a real environment variable, set per clone in the gitignored
`.claude/settings.local.json`; the path contains spaces, so quote it):

| Effort | Map                                          |
| ------ | -------------------------------------------- |
| Client | `$FM_VAULT/Client Issues/client-half/map.md` |
| Server | `$FM_VAULT/Server Issues/server-half/map.md` |

The decisions that produced this package:

- `Client Issues/client-half/issues/02-shared-seam-validation.md` — what the
  package is, what it contains, how it is shared and versioned. Recorded as
  ADR `docs/adr/0001-shared-seam.md` in `fm-squad-planner-client`.
- `Client Issues/client-half/issues/14-create-shared-package.md` — the task
  that created and published it.
- `Server Issues/server-half/issues/07-squad-entities.md` and `05-save-spine.md`
  — the DDL whose checked text `test/fixtures/ddl-vocabularies.sql` copies.
- `Server Issues/server-half/issues/10-canonical-import-format.md` — what will
  fill the `./import-format` subpath.

**If a session working here surfaces a decision**, put it on the owning
effort's ticket — client for the storage interface and the review screen,
server for the API and the schema — not in a file in this repo. If the vault
path is refused because it is outside the working directory, say so rather than
writing a local issues directory instead.

The cross-effort frontier is derived live by a script in the vault root:

```sh
cd "$FM_VAULT" && ./wayfinder-status.py
```
