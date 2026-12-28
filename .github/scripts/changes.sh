#!/bin/sh
# Which packages a push or pull request touches, as `<package>=true|false`
# lines for $GITHUB_OUTPUT.
#
# - A package runs when a file in it changes, except under its docs/ or
#   .claude/, which CI never reads (shared's docs/import-format.md, which a
#   spec checks, still counts).
# - Its dependents run too, but only when what they import changes: shared's
#   src/, package.json or tsconfig.build.json (its dist/ is built from them),
#   or the design system's src/ or package.json.
# - Conformance, the client's remote store against the server image, runs when
#   either changes, or what they import from shared does.
# - The server, the API proxy and conformance all run when either app changes.
#   That merge builds an image, and a release tag on it ships both apps, so
#   ci-gate.mjs asks for all of their jobs.
# - Shared runs when a consumer's pin on it moves, for its pin check.
# - A lockfile change counts as a change to the package.json of each workspace
#   it reaches (lock-changes.mjs).
# - Everything runs when .npmrc, the root vite.config.ts, the setup action or
#   the root package.json changes (bar scripts other than `prepare`, which CI
#   never calls), or when there is no base commit, as in a manual run.
# - Workflow and script changes alone run nothing: a job edited in ci.yml
#   first runs on the next change to its package, or in a manual run.
#
# Usage: changes.sh <base sha>   (compares it with HEAD)
set -eu

dir=$(dirname "$0")
base=${1:-}
all=false
pin=false
if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  all=true
  files=
else
  files=$(git diff --name-only "$base" HEAD |
    awk '$0 == "packages/shared/docs/import-format.md" || $0 !~ /^(apps|packages)\/[^\/]+\/(docs|\.claude)\//')
fi

has() { printf '%s\n' "$files" | grep -qE "$1"; }

if [ "$all" = false ] && has '^package\.json$'; then
  keys=$(node "$dir/package-changes.mjs" "$base" package.json)
  if printf '%s\n' "$keys" | grep -v '^scripts\.' | grep -q . || printf '%s\n' "$keys" | grep -qx 'scripts\.prepare'; then
    all=true
  fi
fi

for consumer in apps/client apps/server packages/design-system; do
  if [ "$all" = false ] && has "^$consumer/package\.json\$" &&
    node "$dir/package-changes.mjs" "$base" "$consumer/package.json" | grep -qE '^[a-zA-Z]*[dD]ependencies\.@thoross/fm-squad-planner-shared$'; then
    pin=true
  fi
done

if [ "$all" = false ] && has '^package-lock\.json$'; then
  lock=$(node "$dir/lock-changes.mjs" "$base")
  if [ "$lock" = all ]; then
    all=true
  else
    files=$(printf '%s\n%s' "$files" "$lock")
  fi
fi

root='^(\.npmrc|vite\.config\.ts|\.github/actions/)'
shared_api='^packages/shared/(src/|package\.json$|tsconfig\.build\.json$)'
design_system_api='^packages/design-system/(src/|package\.json$)'
release='^apps/(server|api-proxy)/'

out() {
  if [ "$all" = true ] || has "$root|$2"; then
    echo "$1=true"
  else
    echo "$1=false"
  fi
}

if [ "$pin" = true ]; then out shared '.'; else out shared '^packages/shared/'; fi
out design_system "$shared_api|^packages/design-system/"
out client "$shared_api|$design_system_api|^apps/client/"
out server "$shared_api|$release"
out api_proxy "$shared_api|$release"
out conformance "$shared_api|$release|^apps/client/"
