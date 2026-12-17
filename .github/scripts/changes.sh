#!/bin/sh
# Which packages a push or pull request touches, as `<package>=true|false`
# lines for $GITHUB_OUTPUT. A package also runs when a workspace it imports
# changes, and everything runs when a root file (the root package.json, the
# root vite.config.ts, the setup action every job uses) changes or the base
# commit is unknown. Workflow and script changes alone run no package: a job
# edited in ci.yml first runs on the next change to its package.
# A lockfile change runs only the workspaces whose dependencies it reaches
# (lock-changes.mjs).
#
# Usage: changes.sh <base sha>   (compares it with HEAD)
set -eu

base=${1:-}
all=false
if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  all=true
  files=
else
  files=$(git diff --name-only "$base" HEAD)
fi

# Stand-in paths for the workspaces the lockfile change reaches, so the
# patterns below pick them up.
if [ "$all" = false ] && printf '%s\n' "$files" | grep -qx 'package-lock\.json'; then
  lock=$(node "$(dirname "$0")/lock-changes.mjs" "$base")
  if [ "$lock" = all ]; then
    all=true
  else
    files=$(printf '%s\n%s' "$files" "$lock")
  fi
fi

root='^(package\.json|\.npmrc|vite\.config\.ts|\.github/actions/)'
shared='^packages/shared/'
design_system='^packages/design-system/'

out() {
  if [ "$all" = true ] || printf '%s\n' "$files" | grep -qE "$root|$2"; then
    echo "$1=true"
  else
    echo "$1=false"
  fi
}

# A consumer's package.json holds its pin on shared, which shared's job checks.
out shared "$shared|^(apps/client|apps/server|packages/design-system)/package\.json\$"
out design_system "$shared|$design_system"
out client "$shared|$design_system|^apps/client/"
out server "$shared|^apps/server/"
