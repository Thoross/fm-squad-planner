# Commit conventions: Conventional Commits

Every commit subject in this repo follows
[Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>[(scope)][!]: <description>

[body]

[footers]
```

## The rule, exactly as enforced

- **Type** — one of `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`,
  `refactor`, `revert`, `style`, `test`.
- **Scope** — optional, lowercase, in parentheses: `feat(api):`. Use the area
  touched (`api`, `db`, `auth`, `email`, `docs`).
- **`!`** — marks a breaking change: `chore!:` or `feat(api)!:`.
- **Description** — present-tense imperative ("add", not "added", "adds" or
  "adding"), no trailing period, subject 72 characters or fewer.
- **Body** — optional, separated from the subject by one blank line. Say *why*,
  not *what*; the diff already says what.

Examples:

```
feat(api): add save upsert endpoint
fix: stop the RLS check reading the service-role key
chore!: drop legacy anon key support
docs: record where Supabase keys live
```

## How it is enforced

Two layers, running the **same script**, so they cannot disagree:

1. **Locally** — `.githooks/commit-msg`, a dependency-free POSIX shell
   validator. It is committed to the repo but git does not use a committed
   hooks directory by default, so **each clone must opt in once**:

   ```sh
   git config core.hooksPath .githooks
   # or, equivalently:
   mise run setup
   ```

2. **On pull requests** — `.github/workflows/commit-lint.yml` runs that same
   hook over every non-merge commit in the PR. This is the backstop for a clone
   that never ran the command above.

The workflow also checks the **pull request title**, because a squash merge
discards the individual subjects and uses the title as the commit message. If
only the commits were checked, the convention would break at the moment of
merge.

A commit can be let through deliberately with `git commit --no-verify`, but CI
will still object, so prefer rewording.

## What is not enforced

- **History before this was introduced.** The first four commits predate the
  convention (`first commit`, `Ignore agent-local files`, …) and are left
  alone. Rewriting published history to satisfy a new rule costs more than it
  returns.
- **Merge and revert subjects**, and `fixup!` / `squash!` / `amend!` commits,
  which git generates itself and which are passed through untouched.
- **Semantic versioning or changelog generation.** The convention is adopted
  here for legible history, not because anything consumes it yet. If release
  tooling arrives later, the history will already be in the shape it wants.

## The other repos

`fm-squad-planner-client` and `fm-squad-planner-infra` enforce the same rule
with the same hook and the same PR check, and each clone opts in the same way.
The workflow is byte-identical in all three. The hooks run identical checks
and differ only in their comments and examples. Change the rule in all three,
or the repos drift apart.
