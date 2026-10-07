#!/usr/bin/env bash
# The `ci-passed` decision (openspec ci-docs-only-fast-path, design D4).
# Env: RESULTS = toJSON(needs) of the `ci-passed` job; CODE = the `changes` job's `code` output.
#
# `changes` and `openspec` must always succeed. Every other job is a code check: it must
# succeed when CODE is `true`, and must be `skipped` when CODE is `false` (docs-only PR).
# Anything else — including a code check skipped on a code PR — fails the gate.
set -euo pipefail

echo "$RESULTS" | jq -r 'to_entries[] | "\(.key): \(.value.result)"'
echo "code: ${CODE:-<unset>}"

failed=$(echo "$RESULTS" | jq -r --arg code "${CODE:-}" '
  [ to_entries[]
    | select(
        if .key == "changes" or .key == "openspec" then .value.result != "success"
        elif $code == "false" then .value.result != "skipped"
        else .value.result != "success"
        end)
    | "\(.key)=\(.value.result)" ]
  | join(", ")')

if [ -n "$failed" ]; then
  echo "::error title=CI gate failed::Did not succeed: $failed"
  exit 1
fi
