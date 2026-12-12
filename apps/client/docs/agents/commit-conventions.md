# Commit conventions

Every commit message in this repo is a [Conventional Commit](https://www.conventionalcommits.org/en/v1.0.0/).
This is **enforced**, not advisory — see *Enforcement* below.

## The shape

```
<type>[(scope)][!]: <description>

[body]

[footers]
```

```
feat(depth-chart): assign a player to a slot by keyboard
fix: stop the star scale leaking across a youth boundary
refactor(storage)!: return a Result rather than throwing
chore(deps): bump svelte to 5.57.3
```

## Types

| Type       | For                                                                 |
| ---------- | ------------------------------------------------------------------- |
| `feat`     | A capability the user can see                                       |
| `fix`      | A bug fix                                                           |
| `refactor` | Behaviour unchanged, structure changed                              |
| `perf`     | Behaviour unchanged, faster                                         |
| `test`     | Tests only                                                          |
| `docs`     | Documentation only, including `docs/` and `CLAUDE.md`               |
| `style`    | Formatting only — whitespace, Prettier. Never a logic change        |
| `build`    | Build config, dependencies, the toolchain                           |
| `ci`       | `.github/`, hooks, anything that runs in CI                         |
| `chore`    | Housekeeping that fits nothing above. Not a dumping ground          |
| `revert`   | Reverting an earlier commit; name it in the body                    |

## Scopes

Optional, lowercase, and only where it genuinely narrows things. Current
vocabulary — extend it rather than inventing synonyms:

`storage`, `local-storage`, `api-client`, `auth`, `save`, `squad`,
`depth-chart`, `import`, `transfer`, `roles`, `design-system`, `select`,
`routing`, `registration`, `budget`, `deps`, `ci`, `docs`.

`storage` means the storage interface itself; `local-storage` and `api-client`
mean its two implementations.

## Rules the hook checks

- The subject matches `<type>[(scope)][!]: <description>`.
- The subject is **72 characters or fewer**.
- No trailing period on the subject.
- The description is **imperative**: "add", not "added", "adds" or "adding".
  Read it as completing *"this commit will …"*.
- If there is a body, a blank line separates it from the subject.
- `Merge`, `Revert`, `fixup!`, `squash!` and `amend!` subjects pass untouched —
  git generates those.

## Rules the hook cannot check

- **The body explains why, not what.** The diff already says what changed.
- **A breaking change gets `!`** *and* a `BREAKING CHANGE:` footer saying what
  callers must do. In this repo that mostly means the storage interface: a
  change there breaks both implementations and may break the server's contract.
- **One logical change per commit.** If the subject needs an "and", split it.
- **Cross-repo work**: when a commit implements half of a decision shared with
  `fm-squad-planner-server`, name the ticket in the body so the two halves can
  be found together.

## Enforcement

Three layers, because each catches what the last one misses:

1. **`.githooks/commit-msg`** rejects a bad message at commit time. Enabled per
   clone by `git config core.hooksPath .githooks`; `npm install` does this for
   you via the `prepare` script.
2. **`.github/workflows/commit-lint.yml`** runs the *same* script against every
   commit in a pull request, for anyone who cloned and never installed.
3. **The same workflow also checks the pull request title**, because a squash
   merge discards the individual subjects and uses the title instead.

The workflow is byte-identical to `fm-squad-planner-server`'s and
`fm-squad-planner-infra`'s, and the hook runs the same checks as theirs,
differing only in its comments and examples. **Change all three or none.**

## Agent sessions

Write the subject as a Conventional Commit on the first attempt — the hook
rejects the commit rather than fixing it, and a rejected commit in a scripted
session is a stall. Keep the attribution trailers this repo already uses
(`Co-Authored-By:`, `Claude-Session:`) in the footer block; they are footers and
the hook ignores them.

Do not pass `--no-verify`. If a message genuinely cannot be made to fit, that is
a sign the commit is doing more than one thing.
