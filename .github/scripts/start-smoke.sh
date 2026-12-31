#!/usr/bin/env bash
# Starts the staging smoke after a deploy by hand, for ci.yml and
# server-deploy.yml. A first push needs nothing: staging-smoke.yml runs on it.
#
# - A re-run deploy re-runs its own commit's smoke, which is what a client-v*
#   tag on that commit reads. One still waiting will see the deploy itself.
# - A manual run deploys main's head, so it starts a new smoke there.
#
# Usage: start-smoke.sh   (in Actions, with GH_TOKEN set and `actions: write`)
set -euo pipefail

if [ "$GITHUB_EVENT_NAME" = workflow_dispatch ]; then
  gh workflow run staging-smoke.yml --repo "$GITHUB_REPOSITORY" --ref main
  exit
fi

run=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow staging-smoke.yml --event push \
  --commit "$GITHUB_SHA" --limit 1 --json databaseId --jq '.[0].databaseId')
# On its own line: inside the `if`, a failed call would pass for "not completed".
status=$(gh run view "$run" --repo "$GITHUB_REPOSITORY" --json status --jq .status)
if [ "$status" = completed ]; then
  gh run rerun "$run" --repo "$GITHUB_REPOSITORY"
fi
