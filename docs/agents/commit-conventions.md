# Commit conventions

Every commit message in this repo is a [Conventional Commit](https://www.conventionalcommits.org/en/v1.0.0/).
This is **enforced**, not advisory — see _Enforcement_ below.

## The shape

```
<type>[(scope)][!]: <description>

[body]

[footers]
```

```
feat(catalogue): expose the roles valid for a position group
fix(vocabularies): match the DDL's spelling of long_term_absent
refactor(rejection)!: carry the row label rather than the index
chore(deps): bump zod to 4.6.8
```

## Types

| Type       | For                                                          |
| ---------- | ------------------------------------------------------------ |
| `feat`     | A capability the user can see                                |
| `fix`      | A bug fix                                                    |
| `refactor` | Behaviour unchanged, structure changed                       |
| `perf`     | Behaviour unchanged, faster                                  |
| `test`     | Tests only                                                   |
| `docs`     | Documentation only, including `docs/` and `CLAUDE.md`        |
| `style`    | Formatting only — whitespace, Prettier. Never a logic change |
| `build`    | Build config, dependencies, the toolchain                    |
| `ci`       | `.github/`, hooks, anything that runs in CI                  |
| `chore`    | Housekeeping that fits nothing above. Not a dumping ground   |
| `revert`   | Reverting an earlier commit; name it in the body             |

## Scopes

Optional, lowercase, and only where it genuinely narrows things. Current
vocabulary — extend it rather than inventing synonyms:

`vocabularies`, `entities`, `validation`, `catalogue`, `rejection`,
`import-format`, `storage`, `deps`, `ci`, `docs`.

The scopes are this package's own modules. A commit that touches the rules
_and_ their consumers does not exist here — the consumers install a published
version, so a change lands as a bump on their side.

## Rules the hook checks

- The subject matches `<type>[(scope)][!]: <description>`.
- The subject is **72 characters or fewer**.
- No trailing period on the subject.
- The description is **imperative**: "add", not "added", "adds" or "adding".
  Read it as completing _"this commit will …"_.
- If there is a body, a blank line separates it from the subject.
- `Merge`, `Revert`, `fixup!`, `squash!` and `amend!` subjects pass untouched —
  git generates those.

## Rules the hook cannot check

- **The body explains why, not what.** The diff already says what changed.
- **A breaking change gets `!`** _and_ a `BREAKING CHANGE:` footer saying what
  callers must do. In this repo _both halves of the product_ are the callers:
  anything exported is applied by the client in local mode and by the API on
  every write, so a rename is two deploys, not one.
- **A vocabulary change names the DDL.** The arrays and
  `test/fixtures/ddl-vocabularies.sql` move in the same commit; the body says
  which server ADR the DDL change belongs to.
- **One logical change per commit.** If the subject needs an "and", split it.
- **Cross-repo work**: every commit here is part of a decision owned by one of
  the two efforts' tickets. Name that ticket in the body, since this repo has
  no issues of its own to point at.

## Enforcement

Three layers, because each catches what the last one misses:

1. **`.githooks/commit-msg`** rejects a bad message at commit time. Enabled per
   clone by `mise run setup`, or by `npm install` via the `prepare` script.
2. **`.github/workflows/commit-lint.yml`** runs the _same_ script against every
   commit in a pull request, for anyone who cloned and never installed.
3. **The same workflow also checks the pull request title**, because a squash
   merge discards the individual subjects and uses the title instead.

The hook and the workflow are byte-identical to both consumers', so the three
repos cannot drift apart on what is valid. **Change all three or none.**

## Agent sessions

Write the subject as a Conventional Commit on the first attempt — the hook
rejects the commit rather than fixing it, and a rejected commit in a scripted
session is a stall. Keep the attribution trailers this repo already uses
(`Co-Authored-By:`, `Claude-Session:`) in the footer block; they are footers and
the hook ignores them.

Do not pass `--no-verify`. If a message genuinely cannot be made to fit, that is
a sign the commit is doing more than one thing.
